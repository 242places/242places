/** The part of a PostgreSQL client the store needs: a pool, a client or an in-process engine. */
export interface Queryable {
  query<Row extends object = Record<string, unknown>>(text: string, values?: unknown[]): Promise<{ rows: Row[] }>;
}

export type StaffRole = 'reviewer' | 'publisher' | 'access-admin';
const ROLES: readonly string[] = ['reviewer', 'publisher', 'access-admin'] satisfies StaffRole[];

export interface StaffMember {
  memberId: string;
  email: string;
  roles: readonly StaffRole[];
}

export interface StaffSession extends StaffMember {
  sessionId: string;
  expiresAt: Date;
}

export type StaffAction = 'review' | 'publish';

export interface StaffActionRecord {
  id: string;
  action: StaffAction;
  resource: string;
  targetId: string;
  createdAt: Date;
}

export interface SignInMember extends StaffMember {
  /** The provider subject pinned at the first sign-in, if any. */
  oidcSubject: string | null;
}

export interface SignInAttempt {
  stateHash: Buffer;
  bindingHash: Buffer;
  nonce: string;
  codeVerifier: string;
}

/** The persistence the staff sign-in needs. Every statement runs with the application role's privileges. */
export interface StaffStore {
  startSignIn(attempt: SignInAttempt, ttlSeconds: number): Promise<void>;
  /** Consumes the attempt: a second call with the same state returns nothing. */
  takeSignIn(stateHash: Buffer, bindingHash: Buffer): Promise<Pick<SignInAttempt, 'nonce' | 'codeVerifier'> | undefined>;
  findMemberByEmail(email: string): Promise<SignInMember | undefined>;
  /** Pins the subject on first use and returns whether the member is bound to this subject. */
  bindSubject(memberId: string, subject: string): Promise<boolean>;
  openSession(memberId: string, tokenHash: Buffer, ttlSeconds: number): Promise<{ sessionId: string; expiresAt: Date }>;
  /** Looks up a live session with the member's current roles: expired, revoked or revoked-member rows are not found. */
  findSession(tokenHash: Buffer): Promise<StaffSession | undefined>;
  endSession(tokenHash: Buffer): Promise<void>;
  /** Appends an editorial decision to the audit trail, which the application can never rewrite. */
  recordAction(memberId: string, action: StaffAction, resource: string, targetId: string): Promise<StaffActionRecord>;
}

interface MemberRow { member_id: string; email: string; roles: string[]; oidc_subject?: string | null }
interface SessionRow extends MemberRow { session_id: string; expires_at: Date }

/** Roles outside the known set grant nothing, even if a row somehow carries them. */
function knownRoles(roles: readonly string[]): StaffRole[] {
  return roles.filter((role): role is StaffRole => ROLES.includes(role));
}

function member(row: MemberRow): StaffMember {
  return { memberId: row.member_id, email: row.email, roles: knownRoles(row.roles) };
}

export class PgStaffStore implements StaffStore {
  readonly #db: Queryable;

  constructor(db: Queryable) {
    this.#db = db;
  }

  async startSignIn(attempt: SignInAttempt, ttlSeconds: number): Promise<void> {
    // Expired attempts are removed in the same statement, so abandoned sign-ins cannot accumulate.
    await this.#db.query(
      `WITH purge AS (DELETE FROM editorial.staff_login_attempt WHERE expires_at <= now())
       INSERT INTO editorial.staff_login_attempt (state_hash, binding_hash, nonce, code_verifier, expires_at)
       VALUES ($1, $2, $3, $4, now() + ($5::int * interval '1 second'))`,
      [attempt.stateHash, attempt.bindingHash, attempt.nonce, attempt.codeVerifier, ttlSeconds]);
  }

  async takeSignIn(stateHash: Buffer, bindingHash: Buffer) {
    const { rows } = await this.#db.query<{ nonce: string; code_verifier: string }>(
      `DELETE FROM editorial.staff_login_attempt
       WHERE state_hash = $1 AND binding_hash = $2 AND expires_at > now()
       RETURNING nonce, code_verifier`, [stateHash, bindingHash]);
    const row = rows[0];
    return row && { nonce: row.nonce, codeVerifier: row.code_verifier };
  }

  async findMemberByEmail(email: string): Promise<SignInMember | undefined> {
    const { rows } = await this.#db.query<MemberRow>(
      `SELECT id AS member_id, email, roles, oidc_subject FROM editorial.staff_member
       WHERE email = $1 AND revoked_at IS NULL`, [email.trim().toLowerCase()]);
    const row = rows[0];
    return row && { ...member(row), oidcSubject: row.oidc_subject ?? null };
  }

  async bindSubject(memberId: string, subject: string): Promise<boolean> {
    try {
      const { rows } = await this.#db.query<{ oidc_subject: string }>(
        `UPDATE editorial.staff_member SET oidc_subject = COALESCE(oidc_subject, $2)
         WHERE id = $1 AND revoked_at IS NULL RETURNING oidc_subject`, [memberId, subject]);
      return rows[0]?.oidc_subject === subject;
    } catch (error) {
      // The subject already belongs to another member.
      if ((error as { code?: string }).code === '23505') return false;
      throw error;
    }
  }

  async openSession(memberId: string, tokenHash: Buffer, ttlSeconds: number) {
    // Sessions kept for audit are bounded by a definer function: the application login has no DELETE.
    await this.#db.query('SELECT editorial.purge_staff_sessions()');
    const { rows } = await this.#db.query<{ id: string; expires_at: Date }>(
      `INSERT INTO editorial.staff_session (token_hash, staff_member_id, expires_at)
       VALUES ($1, $2, now() + ($3::int * interval '1 second')) RETURNING id, expires_at`,
      [tokenHash, memberId, ttlSeconds]);
    const row = rows[0]!;
    return { sessionId: row.id, expiresAt: row.expires_at };
  }

  async findSession(tokenHash: Buffer): Promise<StaffSession | undefined> {
    const { rows } = await this.#db.query<SessionRow>(
      `SELECT s.id AS session_id, s.expires_at, m.id AS member_id, m.email, m.roles
       FROM editorial.staff_session s JOIN editorial.staff_member m ON m.id = s.staff_member_id
       WHERE s.token_hash = $1 AND s.revoked_at IS NULL AND s.expires_at > now() AND m.revoked_at IS NULL`, [tokenHash]);
    const row = rows[0];
    return row && { ...member(row), sessionId: row.session_id, expiresAt: row.expires_at };
  }

  async endSession(tokenHash: Buffer): Promise<void> {
    await this.#db.query(
      'UPDATE editorial.staff_session SET revoked_at = now() WHERE token_hash = $1 AND revoked_at IS NULL', [tokenHash]);
  }

  async recordAction(memberId: string, action: StaffAction, resource: string, targetId: string): Promise<StaffActionRecord> {
    const { rows } = await this.#db.query<{ id: string; action: StaffAction; resource: string; target_id: string; created_at: Date }>(
      `INSERT INTO editorial.staff_action (staff_member_id, action, resource, target_id)
       VALUES ($1, $2, $3, $4) RETURNING id, action, resource, target_id, created_at`,
      [memberId, action, resource, targetId]);
    const row = rows[0]!;
    return { id: row.id, action: row.action, resource: row.resource, targetId: row.target_id, createdAt: row.created_at };
  }
}

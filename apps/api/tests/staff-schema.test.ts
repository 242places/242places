import assert from 'node:assert/strict';
import { test } from 'node:test';
import { asRole, createEditorialDatabase } from './support/database.ts';

const hash = (byte: string) => `decode(repeat('${byte}', 32), 'hex')`;
const member = "INSERT INTO editorial.staff_member (email, roles) VALUES ('reviewer@example.test', ARRAY['reviewer'])";

async function refuses(db: Awaited<ReturnType<typeof createEditorialDatabase>>, statement: string, pattern: RegExp) {
  await assert.rejects(db.exec(statement), pattern, statement);
}

test('a staff member is a normalized allowlist entry with known roles', async t => {
  const db = await createEditorialDatabase();
  t.after(() => db.close());
  await db.exec(member);
  await db.exec("INSERT INTO editorial.staff_member (email, roles) VALUES ('both@example.test', ARRAY['reviewer','publisher'])");
  const row = (await db.query<{ id: string; oidc_subject: string | null; revoked_at: string | null }>(
    "SELECT id, oidc_subject, revoked_at FROM editorial.staff_member WHERE email = 'reviewer@example.test'")).rows[0]!;
  assert.match(row.id, /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/, 'a random version 4 identifier');
  assert.equal(row.oidc_subject, null);
  assert.equal(row.revoked_at, null);
  for (const [statement, pattern] of [
    ["INSERT INTO editorial.staff_member (email, roles) VALUES ('Mixed@Example.test', ARRAY['reviewer'])", /staff_member_email_normalized/],
    ["INSERT INTO editorial.staff_member (email, roles) VALUES (' padded@example.test', ARRAY['reviewer'])", /staff_member_email_normalized/],
    ["INSERT INTO editorial.staff_member (email, roles) VALUES ('no-at-sign', ARRAY['reviewer'])", /staff_member_email_normalized/],
    ["INSERT INTO editorial.staff_member (email, roles) VALUES ('two@@example.test', ARRAY['reviewer'])", /staff_member_email_normalized/],
    ["INSERT INTO editorial.staff_member (email, roles) VALUES ('empty@example.test', ARRAY[]::text[])", /staff_member_roles_known/],
    ["INSERT INTO editorial.staff_member (email, roles) VALUES ('admin@example.test', ARRAY['administrator'])", /staff_member_roles_known/],
    ["INSERT INTO editorial.staff_member (email, roles) VALUES ('mixed@example.test', ARRAY['reviewer','owner'])", /staff_member_roles_known/],
    [member, /staff_member_email_key/],
    ["INSERT INTO editorial.staff_member (email, roles, oidc_subject) VALUES ('blank@example.test', ARRAY['reviewer'], '')", /staff_member_oidc_subject_present/],
  ] as const) await refuses(db, statement, pattern);
});

test('one provider subject belongs to one member, and unbound members may coexist', async t => {
  const db = await createEditorialDatabase();
  t.after(() => db.close());
  await db.exec(`${member}; INSERT INTO editorial.staff_member (email, roles) VALUES ('second@example.test', ARRAY['publisher']);
    INSERT INTO editorial.staff_member (email, roles) VALUES ('third@example.test', ARRAY['publisher'])`);
  await db.exec("UPDATE editorial.staff_member SET oidc_subject = 'subject-1' WHERE email = 'reviewer@example.test'");
  await refuses(db, "UPDATE editorial.staff_member SET oidc_subject = 'subject-1' WHERE email = 'second@example.test'", /staff_member_oidc_subject_key/);
});

test('a session stores only a SHA-256 digest and must expire after it is created', async t => {
  const db = await createEditorialDatabase();
  t.after(() => db.close());
  await db.exec(member);
  const insert = (digest: string, expires: string) => `INSERT INTO editorial.staff_session (token_hash, staff_member_id, expires_at)
    SELECT ${digest}, id, ${expires} FROM editorial.staff_member`;
  await db.exec(insert(hash('ab'), "now() + interval '1 hour'"));
  await refuses(db, insert(hash('ab'), "now() + interval '1 hour'"), /staff_session_token_hash_key/);
  await refuses(db, insert("decode('abcd', 'hex')", "now() + interval '1 hour'"), /staff_session_token_hash_sha256/);
  await refuses(db, insert("'plain-session-token'::bytea", "now() + interval '1 hour'"), /staff_session_token_hash_sha256/);
  await refuses(db, insert(hash('cd'), "now() - interval '1 second'"), /staff_session_expires_after_creation/);
  await refuses(db, `INSERT INTO editorial.staff_session (token_hash, staff_member_id, expires_at)
    VALUES (${hash('ef')}, gen_random_uuid(), now() + interval '1 hour')`, /foreign key/);
});

test('a sign-in attempt carries hashed state and binding, a nonce and an RFC 7636 verifier', async t => {
  const db = await createEditorialDatabase();
  t.after(() => db.close());
  const attempt = (state: string, binding: string, nonce: string, verifier: string, expires = "now() + interval '10 minutes'") =>
    `INSERT INTO editorial.staff_login_attempt (state_hash, binding_hash, nonce, code_verifier, expires_at)
     VALUES (${state}, ${binding}, '${nonce}', '${verifier}', ${expires})`;
  await db.exec(attempt(hash('01'), hash('02'), 'n', 'v'.repeat(43)));
  await db.exec(attempt(hash('03'), hash('02'), 'n', 'v'.repeat(128)));
  await refuses(db, attempt(hash('01'), hash('02'), 'n', 'v'.repeat(43)), /staff_login_attempt_pkey/);
  await refuses(db, attempt(hash('04'), hash('02'), 'n', 'v'.repeat(42)), /staff_login_attempt_verifier_length/);
  await refuses(db, attempt(hash('04'), hash('02'), 'n', 'v'.repeat(129)), /staff_login_attempt_verifier_length/);
  await refuses(db, attempt(hash('04'), hash('02'), '', 'v'.repeat(43)), /staff_login_attempt_nonce_present/);
  await refuses(db, attempt("decode('01', 'hex')", hash('02'), 'n', 'v'.repeat(43)), /staff_login_attempt_state_sha256/);
  await refuses(db, attempt(hash('05'), "decode('02', 'hex')", 'n', 'v'.repeat(43)), /staff_login_attempt_binding_sha256/);
  await refuses(db, attempt(hash('06'), hash('02'), 'n', 'v'.repeat(43), "now() - interval '1 minute'"), /staff_login_attempt_expires_after_creation/);
});

test('the application login records sessions and attempts but cannot add or alter a member', async t => {
  const db = await createEditorialDatabase();
  t.after(() => db.close());
  await db.exec(member);
  await asRole(db, 'places_editor', async () => {
    await db.exec("UPDATE editorial.staff_member SET oidc_subject = 'subject-1' WHERE email = 'reviewer@example.test'");
    await db.exec(`INSERT INTO editorial.staff_session (token_hash, staff_member_id, expires_at)
      SELECT ${hash('ab')}, id, now() + interval '1 hour' FROM editorial.staff_member`);
    await db.exec('UPDATE editorial.staff_session SET revoked_at = now()');
    await db.exec(`INSERT INTO editorial.staff_login_attempt (state_hash, binding_hash, nonce, code_verifier, expires_at)
      VALUES (${hash('01')}, ${hash('02')}, 'n', '${'v'.repeat(43)}', now() + interval '10 minutes')`);
    const taken = await db.query(`DELETE FROM editorial.staff_login_attempt WHERE state_hash = ${hash('01')} RETURNING nonce`);
    assert.equal(taken.rows.length, 1);
    for (const statement of [
      "INSERT INTO editorial.staff_member (email, roles) VALUES ('intruder@example.test', ARRAY['publisher'])",
      "UPDATE editorial.staff_member SET roles = ARRAY['publisher']",
      'UPDATE editorial.staff_member SET revoked_at = NULL',
      "UPDATE editorial.staff_member SET email = 'other@example.test'",
      'DELETE FROM editorial.staff_member',
      "UPDATE editorial.staff_session SET expires_at = now() + interval '1 year'",
      'UPDATE editorial.staff_session SET revoked_at = NULL, token_hash = token_hash',
      'DELETE FROM editorial.staff_session',
      "UPDATE editorial.staff_login_attempt SET nonce = 'other'",
    ]) await refuses(db, statement, /permission denied/);
  });
});

test('the public reader role cannot see any staff table', async t => {
  const db = await createEditorialDatabase();
  t.after(() => db.close());
  await db.exec(member);
  await asRole(db, 'places_reader', async () => {
    for (const table of ['staff_member', 'staff_session', 'staff_login_attempt']) {
      await refuses(db, `SELECT count(*) FROM editorial.${table}`, /permission denied/);
    }
  });
});

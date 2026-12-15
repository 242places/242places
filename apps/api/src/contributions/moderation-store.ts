import type { Pool } from 'pg';
import type { ContributionInput } from './input.ts';
import type { ContributionStatus } from './store.ts';

export const reviewStatuses = ['pending', 'changes-requested', 'rejected', 'approved', 'published'] as const;
export const reviewDecisions = ['request-changes', 'reject', 'approve'] as const;
type Decision = typeof reviewDecisions[number];
type ReviewResult = 'accepted' | 'forbidden' | 'not-found' | 'conflict' | 'invalid';

export interface ReviewRequest {
  decision: Decision;
  reason: string;
  revision: number;
  requestId: string;
}
interface ProposalRow {
  id: string;
  proposal: ContributionInput;
  status: ContributionStatus;
  createdAt: Date;
  revision: number;
}
interface DecisionRow {
  decision: Decision;
  reason: string;
  createdAt: Date;
}

export function postgresModeration(pool: Pick<Pool, 'query'>) {
  const projection = 'id, proposal, status, created_at AS "createdAt", revision';
  return {
    async list(status: ContributionStatus | "resolved" | null) {
      const result = await pool.query<ProposalRow>(`SELECT ${projection} FROM editorial.contribution
        WHERE ($1::text IS NULL OR status = $1 OR ($1 = 'resolved' AND status IN ('approved', 'rejected', 'published'))) ORDER BY created_at DESC, id LIMIT 100`, [status]);
      return result.rows;
    },
    async detail(id: string) {
      const result = await pool.query<ProposalRow & { history: DecisionRow[]; photos: { slot: number; removed: boolean }[] }>(
        `SELECT ${projection}, coalesce((
          SELECT jsonb_agg(jsonb_build_object(
            'decision', decision, 'reason', reason, 'createdAt', created_at) ORDER BY base_revision)
          FROM editorial.contribution_decision WHERE contribution_id = contribution.id
        ), '[]'::jsonb) AS history, coalesce((
          SELECT jsonb_agg(jsonb_build_object('slot', slot, 'removed', removed_at IS NOT NULL) ORDER BY slot)
          FROM editorial.contribution_photo WHERE contribution_id = contribution.id AND size = 384
        ), '[]'::jsonb) AS photos
        FROM editorial.contribution WHERE id = $1`, [id],
      );
      return result.rows[0];
    },
    async photo(id: string, slot: number) {
      const result = await pool.query<{ image: Buffer }>(
        `SELECT image FROM editorial.contribution_photo WHERE contribution_id = $1 AND slot = $2
          ORDER BY size DESC LIMIT 1`, [id, slot],
      );
      const image = result.rows[0]?.image;
      return image && Buffer.from(image);
    },
    async setPhotoRemoved(id: string, actor: string, slot: number, removed: boolean, revision: number) {
      const result = await pool.query<{ result: ReviewResult }>(
        'SELECT editorial.set_contribution_photo_removed($1,$2,$3,$4,$5) AS result',
        [id, actor, slot, removed, revision],
      );
      return result.rows[0]!.result;
    },
    async decide(id: string, memberId: string, input: ReviewRequest) {
      const result = await pool.query<{ result: ReviewResult }>(
        'SELECT editorial.review_contribution($1,$2,$3,$4,$5,$6) AS result',
        [id, memberId, input.decision, input.reason, input.revision, input.requestId],
      );
      return result.rows[0]!.result;
    },
  };
}

export type ModerationStore = ReturnType<typeof postgresModeration>;

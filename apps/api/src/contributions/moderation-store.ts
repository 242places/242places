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
  author?: string;
  id: string;
  proposal: ContributionInput;
  status: ContributionStatus;
  createdAt: Date;
  revision: number;
  localityNames?: Record<string, string> | null;
  photoStatus: 'ready' | 'processing' | 'failed';
}
interface DecisionRow {
  decision: Decision;
  reason: string;
  createdAt: Date;
}

export function postgresModeration(pool: Pick<Pool, 'query'>) {
  const projection = 'id, proposal, status, created_at AS "createdAt", revision, photo_status AS "photoStatus"';
  return {
    async list(status: ContributionStatus | "resolved" | null, search = '', limit = 100, offset = 0) {
      const where = `WHERE ($1::text IS NULL OR status = $1 OR
        ($1 = 'resolved' AND status IN ('approved', 'rejected', 'published','superseded')))
        AND ($2 = '' OR strpos(lower(proposal->>'title'), lower($2)) > 0)`;
      const result = await pool.query<ProposalRow & { photoSlots: number[]; total: number }>(
        `SELECT ${projection}, count(*) OVER ()::int AS total, ARRAY(
          SELECT slot FROM editorial.contribution_photo
          WHERE contribution_id = contribution.id AND size = 384 AND removed_at IS NULL
          ORDER BY slot
        ) AS "photoSlots" FROM editorial.contribution ${where}
        ORDER BY created_at DESC, id LIMIT $3 OFFSET $4`, [status, search, limit, offset],
      );
      const total = result.rows[0]?.total ?? (offset > 0
        ? (await pool.query<{ total: number }>(
          `SELECT count(*)::int AS total FROM editorial.contribution ${where}`, [status, search],
        )).rows[0]!.total : 0);
      return { rows: result.rows, total };
    },
    async detail(id: string) {
      const result = await pool.query<ProposalRow & { history: DecisionRow[]; photos: { slot: number; removed: boolean }[] }>(
        `SELECT ${projection}, staff_author_id AS author, coalesce((
          SELECT jsonb_agg(jsonb_build_object(
            'decision', decision, 'reason', reason, 'createdAt', created_at) ORDER BY base_revision)
          FROM editorial.contribution_decision WHERE contribution_id = contribution.id
        ), '[]'::jsonb) AS history, coalesce((
          SELECT jsonb_agg(jsonb_build_object('slot', slot, 'removed', removed_at IS NOT NULL) ORDER BY slot)
          FROM editorial.contribution_photo WHERE contribution_id = contribution.id AND size = 384
        ), '[]'::jsonb) AS photos, (
          SELECT jsonb_object_agg(unit.id, unit.name)
          FROM editorial.administrative_unit AS unit
          WHERE unit.id IN ((contribution.proposal->>'parentId')::uuid, (contribution.proposal->>'placeId')::uuid)
        ) AS "localityNames"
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
      ).catch((error: unknown) => {
        if ((error as { constraint?: string }).constraint === 'contribution_photos_not_ready') return { rows: [{ result: 'photos-not-ready' as const }] };
        const { code, constraint } = error as { code?: string; constraint?: string };
        if (code === '23503' && constraint && [
          'point_of_interest_primary_category_code_fkey','poi_secondary_category_category_code_fkey'
        ].includes(constraint)) return { rows: [{ result: 'category-missing' as const }] };
        if (code && ['23514','23505','23503','40P01','40001'].includes(code))
          return { rows: [{ result: 'conflict' as const }] };
        throw error;
      });
      return result.rows[0]!.result;
    },
  };
}

export type ModerationStore = ReturnType<typeof postgresModeration>;

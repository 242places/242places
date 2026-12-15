import type { Pool } from 'pg';
import type { ContributionInput } from './input.ts';

export type ContributionStatus = 'pending' | 'changes-requested' | 'rejected' | 'approved' | 'published';

export interface ContributionRecord {
  id: string;
  requestDigest: string;
  payloadDigest: string;
  trackingDigest: string;
  expiresAt: Date;
  input: ContributionInput;
}

type SubmissionReceipt = Pick<ContributionRecord, 'id' | 'payloadDigest' | 'trackingDigest' | 'expiresAt'>;

export interface ContributionStore {
  save(record: ContributionRecord): Promise<SubmissionReceipt>;
  status(id: string, digest: string, now: Date): Promise<ContributionStatus | undefined>;
}

export function postgresContributions(pool: Pick<Pool, 'query'>): ContributionStore {
  const receipts = 'id, payload_digest AS "payloadDigest", tracking_digest AS "trackingDigest", expires_at AS "expiresAt"';
  return {
    async save(record) {
      const inserted = await pool.query<SubmissionReceipt>(
        `INSERT INTO editorial.contribution
          (id, request_digest, payload_digest, tracking_digest, expires_at, proposal)
         VALUES ($1, $2, $3, $4, $5, $6)
         ON CONFLICT (request_digest) DO NOTHING RETURNING ${receipts}`,
        [record.id, record.requestDigest, record.payloadDigest, record.trackingDigest,
          record.expiresAt, JSON.stringify(record.input)],
      );
      if (inserted.rows[0]) return inserted.rows[0];
      const existing = await pool.query<SubmissionReceipt>(
        `SELECT ${receipts} FROM editorial.contribution WHERE request_digest = $1`, [record.requestDigest],
      );
      if (!existing.rows[0]) throw new Error('Contribution receipt was unavailable after insert');
      return existing.rows[0];
    },
    async status(id, digest, now) {
      const result = await pool.query<{ status: ContributionStatus }>(
        `SELECT status FROM editorial.contribution
          WHERE id = $1 AND tracking_digest = $2 AND revoked_at IS NULL AND expires_at > $3`,
        [id, digest, now],
      );
      return result.rows[0]?.status;
    },
  };
}

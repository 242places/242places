import type { Pool } from 'pg';
import type { ContributionInput } from './input.ts';

export type ContributionStatus = 'pending' | 'changes-requested' | 'rejected' | 'approved' | 'published';
export type ContributionProgress = { status: ContributionStatus; photoStatus?: 'processing' | 'failed' };
export class PhotoQueueFull extends Error {}

export interface ContributionRecord {
  id: string;
  requestDigest: string;
  payloadDigest: string;
  trackingDigest: string;
  expiresAt: Date;
  input: ContributionInput;
  uploads?: Buffer[];
}

type SubmissionReceipt = Pick<ContributionRecord, 'id' | 'payloadDigest' | 'trackingDigest' | 'expiresAt'>;

export interface ContributionStore {
  save(record: ContributionRecord): Promise<SubmissionReceipt>;
  status(id: string, digest: string, now: Date): Promise<ContributionProgress | undefined>;
}

export function postgresContributions(pool: Pick<Pool, 'query'>): ContributionStore {
  const receipts = 'id, payload_digest AS "payloadDigest", tracking_digest AS "trackingDigest", expires_at AS "expiresAt"';
  return {
    async save(record) {
      const insert = `INSERT INTO editorial.contribution
          (id, request_digest, payload_digest, tracking_digest, expires_at, proposal, photo_status)
         VALUES ($1, $2, $3, $4, $5, $6, $7)
         ON CONFLICT (request_digest) DO NOTHING RETURNING ${receipts}`;
      const uploads = record.uploads?.map(file => file.toString('base64'));
      const args = [record.id, record.requestDigest, record.payloadDigest, record.trackingDigest,
        record.expiresAt, JSON.stringify(record.input), uploads?.length ? 'processing' : 'ready'];
      const inserted = await (uploads?.length
        ? pool.query<SubmissionReceipt>(`WITH added AS (${insert}), queued AS (
          INSERT INTO editorial.contribution_photo_upload (contribution_id, files)
          SELECT id, $8::text[] FROM added
        ) SELECT * FROM added`, [...args, uploads])
        : pool.query<SubmissionReceipt>(insert, args)).catch((error: unknown) => {
        if ((error as { constraint?: string }).constraint === 'contribution_photo_queue_full') throw new PhotoQueueFull();
        throw error;
      });
      if (inserted.rows[0]) return inserted.rows[0];
      const existing = await pool.query<SubmissionReceipt>(
        `SELECT ${receipts} FROM editorial.contribution WHERE request_digest = $1`, [record.requestDigest],
      );
      if (!existing.rows[0]) throw new Error('Contribution receipt was unavailable after insert');
      return existing.rows[0];
    },
    async status(id, digest, now) {
      const result = await pool.query<{ status: ContributionStatus; photoStatus: 'ready' | 'processing' | 'failed' }>(
        `SELECT status, photo_status AS "photoStatus" FROM editorial.contribution
          WHERE id = $1 AND tracking_digest = $2 AND revoked_at IS NULL AND expires_at > $3`,
        [id, digest, now],
      );
      const row = result.rows[0];
      if (!row) return;
      const { status, photoStatus } = row;
      return { status, ...(photoStatus !== 'ready' && { photoStatus }) };
    },
  };
}

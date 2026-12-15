import type { Pool } from 'pg';
import type { ContributionPhoto } from './photos.ts';
import type { ContributionInput } from './input.ts';

export type ContributionStatus = 'pending' | 'changes-requested' | 'rejected' | 'approved' | 'published';

export interface ContributionRecord {
  id: string;
  requestDigest: string;
  payloadDigest: string;
  trackingDigest: string;
  expiresAt: Date;
  input: ContributionInput;
  photos?: ContributionPhoto[];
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
      const insert = `INSERT INTO editorial.contribution
          (id, request_digest, payload_digest, tracking_digest, expires_at, proposal)
         VALUES ($1, $2, $3, $4, $5, $6)
         ON CONFLICT (request_digest) DO NOTHING RETURNING ${receipts}`;
      const args = [record.id, record.requestDigest, record.payloadDigest, record.trackingDigest,
        record.expiresAt, JSON.stringify(record.input)];
      const photos = record.photos?.flatMap((photo, index) => photo.variants.map(variant => ({
        slot: index + 1, size: variant.size, width: variant.width, height: variant.height,
        digest: photo.digest, image: variant.data.toString('base64'),
      })));
      const inserted = photos?.length
        ? await pool.query<SubmissionReceipt>(`WITH added AS (${insert}), photos AS (
          INSERT INTO editorial.contribution_photo (contribution_id, slot, size, width, height, digest, image)
          SELECT added.id, p.slot, p.size, p.width, p.height, p.digest, decode(p.image, 'base64')
          FROM added CROSS JOIN jsonb_to_recordset($7::jsonb)
            AS p(slot smallint, size smallint, width smallint, height smallint, digest text, image text)
        ) SELECT * FROM added`, [...args, JSON.stringify(photos)])
        : await pool.query<SubmissionReceipt>(insert, args);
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

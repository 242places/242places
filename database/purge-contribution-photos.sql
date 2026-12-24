\set ON_ERROR_STOP on
BEGIN;
SET LOCAL ROLE places_migrator;

-- Keep a 30-day recovery window after a reviewer removes a photo or rejects a proposal.
-- Lock the proposal before deleting variants so a concurrent restore cannot lose its data.
WITH candidates AS MATERIALIZED (
    SELECT c.id
    FROM editorial.contribution AS c
    WHERE c.status <> 'published'
      AND (
        EXISTS (SELECT 1 FROM editorial.contribution_photo AS p
                WHERE p.contribution_id = c.id AND p.removed_at <= now() - interval '30 days')
        OR (c.status = 'rejected' AND EXISTS (
            SELECT 1 FROM editorial.contribution_decision AS d
            WHERE d.contribution_id = c.id AND d.decision = 'reject'
              AND d.base_revision = c.revision - 1 AND d.created_at <= now() - interval '30 days'
        ))
      )
    FOR UPDATE OF c SKIP LOCKED
)
DELETE FROM editorial.contribution_photo AS p
USING candidates AS locked, editorial.contribution AS c
WHERE p.contribution_id = locked.id AND c.id = locked.id
  AND (p.removed_at <= now() - interval '30 days'
       OR (c.status = 'rejected' AND EXISTS (
           SELECT 1 FROM editorial.contribution_decision AS d
           WHERE d.contribution_id = c.id AND d.decision = 'reject'
             AND d.base_revision = c.revision - 1 AND d.created_at <= now() - interval '30 days'
       )));

COMMIT;

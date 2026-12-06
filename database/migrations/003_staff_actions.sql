-- Append-only audit of staff editorial actions on catalog records.
-- The application may record and read decisions; it can never rewrite the trail.

CREATE TABLE editorial.staff_action (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    staff_member_id uuid NOT NULL REFERENCES editorial.staff_member (id),
    action text NOT NULL,
    resource text NOT NULL,
    target_id uuid NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT staff_action_action_known CHECK (action IN ('review', 'publish')),
    CONSTRAINT staff_action_resource_known CHECK (resource IN (
        'countries', 'departments', 'communes', 'districts', 'arrondissements',
        'urbanCommunities', 'ruralCommunities', 'neighborhoods', 'villages'))
);
CREATE INDEX staff_action_member_idx ON editorial.staff_action (staff_member_id, created_at DESC);
CREATE INDEX staff_action_target_idx ON editorial.staff_action (resource, target_id);

-- Least privilege: the application login appends and reads, but cannot alter or erase a decision.
REVOKE UPDATE, DELETE ON editorial.staff_action FROM places_editor;

-- Bounded session retention without granting DELETE on sessions to the application login.
-- Expired or revoked sessions are kept for a week for audit, then removed by this definer function.
CREATE INDEX staff_session_expires_idx ON editorial.staff_session (expires_at);
CREATE FUNCTION editorial.purge_staff_sessions() RETURNS integer
    LANGUAGE sql
    SECURITY DEFINER
    SET search_path = pg_catalog, editorial
AS $$
    WITH removed AS (
        DELETE FROM editorial.staff_session
        WHERE expires_at < now() - interval '7 days'
           OR (revoked_at IS NOT NULL AND revoked_at < now() - interval '7 days')
        RETURNING 1
    )
    SELECT count(*)::integer FROM removed;
$$;
REVOKE ALL ON FUNCTION editorial.purge_staff_sessions() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION editorial.purge_staff_sessions() TO places_editor;

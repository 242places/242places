ALTER TABLE editorial.staff_member
    DROP CONSTRAINT staff_member_roles_known,
    ADD CONSTRAINT staff_member_roles_known CHECK (
        cardinality(roles) BETWEEN 1 AND 3
        AND roles <@ ARRAY['reviewer', 'publisher', 'access-admin']::text[]
    );

CREATE TABLE editorial.staff_access_audit (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    actor_id uuid NOT NULL REFERENCES editorial.staff_member(id),
    member_id uuid NOT NULL REFERENCES editorial.staff_member(id),
    previous_roles text[],
    roles text[] NOT NULL,
    previous_revoked boolean,
    revoked boolean NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now()
);
REVOKE ALL ON TABLE editorial.staff_access_audit FROM places_editor;

CREATE FUNCTION editorial.list_staff_access(p_actor uuid)
RETURNS TABLE (id uuid, email text, roles text[], revoked_at timestamptz)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog AS $$
    SELECT m.id, m.email, m.roles, m.revoked_at
    FROM editorial.staff_member AS m
    WHERE EXISTS (
        SELECT FROM editorial.staff_member AS actor
        WHERE actor.id = p_actor AND actor.revoked_at IS NULL
          AND 'access-admin' = ANY(actor.roles)
    )
    ORDER BY m.revoked_at IS NOT NULL, m.email;
$$;

-- The database only permits managing reviewer and publisher accounts through the app.
-- Administrators are provisioned with the migration role.
CREATE FUNCTION editorial.change_staff_access(
    p_actor uuid, p_email text, p_roles text[], p_member_id uuid, p_revoked boolean
)
RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE
    target editorial.staff_member%ROWTYPE;
    next_roles text[];
    was_revoked boolean;
BEGIN
    PERFORM 1 FROM editorial.staff_member
    WHERE id = p_actor AND revoked_at IS NULL AND 'access-admin' = ANY(roles)
    FOR SHARE;
    IF NOT FOUND THEN RETURN 'forbidden'; END IF;

    IF p_email IS NOT NULL THEN
        IF p_member_id IS NOT NULL OR p_revoked IS NOT NULL
            OR p_email <> lower(btrim(p_email)) OR char_length(p_email) > 254
            OR p_email !~ '^[^@[:space:]]+@[^@[:space:]]+$'
            OR p_roles IS NULL OR cardinality(p_roles) NOT BETWEEN 1 AND 2
            OR NOT p_roles <@ ARRAY['reviewer', 'publisher']::text[] THEN
            RETURN 'invalid';
        END IF;
        SELECT ARRAY(SELECT DISTINCT unnest(p_roles) ORDER BY 1) INTO next_roles;

        IF EXISTS (SELECT FROM editorial.staff_member
                   WHERE email = p_email AND 'access-admin' = ANY(roles)) THEN
            RETURN 'protected';
        END IF;
        INSERT INTO editorial.staff_member (email, roles) VALUES (p_email, next_roles)
        ON CONFLICT (email) DO NOTHING RETURNING * INTO target;
        IF FOUND THEN
            INSERT INTO editorial.staff_access_audit (actor_id, member_id, roles, revoked)
            VALUES (p_actor, target.id, next_roles, false);
            RETURN 'accepted';
        END IF;
    ELSIF p_member_id IS NULL OR p_revoked IS NULL OR p_roles IS NOT NULL THEN
        RETURN 'invalid';
    END IF;

    SELECT * INTO target FROM editorial.staff_member
    WHERE (id = p_member_id OR email = p_email) AND NOT 'access-admin' = ANY(roles)
    FOR UPDATE;
    IF NOT FOUND THEN
        IF EXISTS (SELECT FROM editorial.staff_member WHERE id = p_member_id OR email = p_email) THEN
            RETURN 'protected';
        END IF;
        RETURN 'not-found';
    END IF;

    next_roles := COALESCE(next_roles, target.roles);
    p_revoked := COALESCE(p_revoked, false);
    was_revoked := target.revoked_at IS NOT NULL;
    IF was_revoked = p_revoked AND target.roles = next_roles THEN RETURN 'accepted'; END IF;

    UPDATE editorial.staff_member SET
        roles = next_roles,
        revoked_at = CASE WHEN p_revoked THEN COALESCE(target.revoked_at, now()) END
    WHERE id = target.id;
    -- A restored account must sign in again. Preserve its verified provider subject.
    UPDATE editorial.staff_session SET revoked_at = now()
    WHERE staff_member_id = target.id AND revoked_at IS NULL;
    INSERT INTO editorial.staff_access_audit
        (actor_id, member_id, previous_roles, roles, previous_revoked, revoked)
    VALUES (p_actor, target.id, target.roles, next_roles, was_revoked, p_revoked);
    RETURN 'accepted';
END;
$$;

REVOKE EXECUTE ON FUNCTION editorial.list_staff_access(uuid) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION editorial.change_staff_access(uuid, text, text[], uuid, boolean) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION editorial.list_staff_access(uuid),
    editorial.change_staff_access(uuid, text, text[], uuid, boolean) TO places_editor;

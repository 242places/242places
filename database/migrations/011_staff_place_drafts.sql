ALTER TABLE editorial.contribution ADD COLUMN staff_author_id uuid REFERENCES editorial.staff_member (id);

CREATE FUNCTION editorial.create_staff_place_draft(
    p_actor uuid, p_id uuid, p_request_digest text, p_payload_digest text,
    p_tracking_digest text, p_proposal jsonb
) RETURNS TABLE(outcome text, draft_id uuid)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog
AS $$
DECLARE
    stored editorial.contribution%ROWTYPE;
    inserted_id uuid;
BEGIN
    PERFORM 1 FROM editorial.staff_member AS actor
        WHERE actor.id = p_actor AND actor.revoked_at IS NULL
          AND actor.roles && ARRAY['reviewer', 'publisher']::text[]
        FOR SHARE;
    IF NOT FOUND THEN
        RETURN QUERY SELECT 'forbidden'::text, NULL::uuid;
        RETURN;
    END IF;
    IF p_proposal->>'type' IS DISTINCT FROM 'new-place'
       OR p_proposal->>'parentId' IS NULL OR p_proposal ? 'placeId' THEN
        RETURN QUERY SELECT 'invalid'::text, NULL::uuid;
        RETURN;
    END IF;

    -- Internal place drafts have no public tracking receipt.
    INSERT INTO editorial.contribution AS c (
        id, request_digest, payload_digest, tracking_digest, expires_at, revoked_at, proposal, staff_author_id
    ) VALUES (p_id, p_request_digest, p_payload_digest, p_tracking_digest, now(), now(), p_proposal, p_actor)
    ON CONFLICT (request_digest) DO NOTHING
    RETURNING c.id INTO inserted_id;
    IF FOUND THEN
        RETURN QUERY SELECT 'saved'::text, inserted_id;
        RETURN;
    END IF;

    SELECT c.* INTO stored FROM editorial.contribution AS c WHERE c.request_digest = p_request_digest;
    IF stored.staff_author_id = p_actor AND stored.payload_digest = p_payload_digest AND stored.proposal = p_proposal THEN
        RETURN QUERY SELECT 'saved'::text, stored.id;
    ELSE
        RETURN QUERY SELECT 'conflict'::text, NULL::uuid;
    END IF;
END;
$$;

REVOKE ALL ON FUNCTION editorial.create_staff_place_draft(uuid, uuid, text, text, text, jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION editorial.create_staff_place_draft(uuid, uuid, text, text, text, jsonb) TO places_editor;

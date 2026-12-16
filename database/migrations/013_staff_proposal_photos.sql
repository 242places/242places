CREATE FUNCTION editorial.save_staff_proposal(
    p_actor uuid, p_id uuid, p_request_digest text, p_payload_digest text,
    p_tracking_digest text, p_proposal jsonb, p_photos jsonb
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
    IF p_proposal->>'type' IS NULL OR p_proposal->>'type' NOT IN ('new-place', 'correction')
       OR (p_proposal->>'type' = 'new-place' AND
           (p_proposal->>'parentId' IS NULL OR p_proposal ? 'placeId'))
       OR (p_proposal->>'type' = 'correction' AND
           (p_proposal->>'placeId' IS NULL OR p_proposal ? 'parentId'))
       OR jsonb_typeof(p_photos) IS DISTINCT FROM 'array'
       OR jsonb_array_length(p_photos) > 9 THEN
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
        INSERT INTO editorial.contribution_photo (contribution_id, slot, size, width, height, digest, image)
        SELECT inserted_id, p.slot, p.size, p.width, p.height, p.digest, decode(p.image, 'base64')
        FROM jsonb_to_recordset(p_photos) AS p(slot smallint, size smallint, width smallint, height smallint, digest text, image text);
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

REVOKE ALL ON FUNCTION editorial.save_staff_proposal(uuid, uuid, text, text, text, jsonb, jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION editorial.save_staff_proposal(uuid, uuid, text, text, text, jsonb, jsonb) TO places_editor;

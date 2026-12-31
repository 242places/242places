CREATE OR REPLACE FUNCTION editorial.save_staff_proposal(
    p_actor uuid, p_id uuid, p_request_digest text, p_payload_digest text,
    p_tracking_digest text, p_proposal jsonb, p_photos jsonb
) RETURNS TABLE(outcome text, draft_id uuid)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE
    stored editorial.contribution%ROWTYPE;
BEGIN
    IF p_proposal->>'type' NOT IN ('new-poi','edit-poi','withdraw-poi') OR p_proposal->>'type' IS NULL THEN
        RETURN QUERY SELECT * FROM editorial.save_locality_proposal(p_actor,p_id,p_request_digest,
            p_payload_digest,p_tracking_digest,p_proposal,p_photos);
        RETURN;
    END IF;
    PERFORM 1 FROM editorial.staff_member WHERE id=p_actor AND revoked_at IS NULL
        AND roles && ARRAY['reviewer','publisher']::text[] FOR SHARE;
    IF NOT FOUND THEN RETURN QUERY SELECT 'forbidden'::text,NULL::uuid; RETURN; END IF;
    IF NOT EXISTS (SELECT FROM editorial.administrative_unit WHERE id=(p_proposal->>'parentId')::uuid
        AND archived_at IS NULL AND kind NOT IN ('country','department'))
        OR NOT EXISTS (SELECT FROM editorial.poi_category WHERE code=p_proposal->>'category')
        OR (CASE WHEN jsonb_typeof(p_photos) IS DISTINCT FROM 'array' THEN true
                ELSE jsonb_array_length(p_photos)>9
                  OR (p_proposal->>'type'='withdraw-poi' AND jsonb_array_length(p_photos)>0)
                  OR EXISTS (SELECT FROM jsonb_array_elements(p_photos) AS item
                             WHERE (item->>'slot')::integer NOT BETWEEN 1 AND 3) END) THEN
        RETURN QUERY SELECT 'invalid'::text,NULL::uuid; RETURN;
    END IF;
    INSERT INTO editorial.contribution(id,request_digest,payload_digest,tracking_digest,expires_at,revoked_at,proposal,staff_author_id)
        VALUES (p_id,p_request_digest,p_payload_digest,p_tracking_digest,now(),now(),p_proposal,p_actor)
        ON CONFLICT (request_digest) DO NOTHING;
    IF FOUND THEN
        INSERT INTO editorial.contribution_photo (contribution_id, slot, size, width, height, digest, image)
        SELECT p_id, p.slot, p.size, p.width, p.height, p.digest, decode(p.image, 'base64')
        FROM jsonb_to_recordset(p_photos) AS p(slot smallint, size smallint, width smallint, height smallint, digest text, image text);
    END IF;
    SELECT * INTO stored FROM editorial.contribution WHERE request_digest=p_request_digest;
    IF stored.staff_author_id=p_actor AND stored.proposal=p_proposal AND stored.payload_digest=p_payload_digest THEN
        RETURN QUERY SELECT 'saved'::text,stored.id;
    ELSE RETURN QUERY SELECT 'conflict'::text,NULL::uuid;
    END IF;
END $$;

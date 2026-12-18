ALTER TABLE editorial.contribution
    ADD COLUMN photo_status text NOT NULL DEFAULT 'ready'
    CHECK (photo_status IN ('ready', 'processing', 'failed'));

GRANT INSERT (photo_status), SELECT (photo_status) ON editorial.contribution TO places_intake;

CREATE TABLE editorial.contribution_photo_upload (
    contribution_id uuid PRIMARY KEY REFERENCES editorial.contribution (id) ON DELETE CASCADE,
    files text[] NOT NULL CHECK (cardinality(files) BETWEEN 1 AND 3),
    lease uuid,
    available_at timestamptz NOT NULL DEFAULT now(),
    attempts smallint NOT NULL DEFAULT 0
);

REVOKE ALL ON editorial.contribution_photo_upload FROM PUBLIC, places_editor, places_reader;
GRANT INSERT (contribution_id, files) ON editorial.contribution_photo_upload TO places_intake;

CREATE FUNCTION editorial.limit_contribution_photo_uploads()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
BEGIN
    -- Bound temporary originals even while the worker is asleep or restarting.
    PERFORM pg_advisory_xact_lock(242, 59);
    IF (SELECT count(*) FROM editorial.contribution_photo_upload) >= 8 THEN
        RAISE EXCEPTION 'The contribution photo queue is full'
            USING ERRCODE = '53300', CONSTRAINT = 'contribution_photo_queue_full';
    END IF;
    RETURN NEW;
END;
$$;

CREATE TRIGGER contribution_photo_queue_limit
    BEFORE INSERT ON editorial.contribution_photo_upload
    FOR EACH ROW EXECUTE FUNCTION editorial.limit_contribution_photo_uploads();

CREATE FUNCTION editorial.claim_contribution_photo_upload(p_lease uuid)
RETURNS TABLE (id uuid, files text[])
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE
    target uuid;
    previous_attempts smallint;
BEGIN
    SELECT c.id, q.attempts INTO target, previous_attempts
    FROM editorial.contribution_photo_upload q JOIN editorial.contribution c ON c.id = q.contribution_id
    WHERE q.available_at <= now()
    ORDER BY q.available_at, c.id LIMIT 1 FOR UPDATE OF c SKIP LOCKED;
    IF NOT FOUND THEN RETURN; END IF;
    IF previous_attempts >= 3 THEN
        DELETE FROM editorial.contribution_photo_upload WHERE contribution_id = target;
        UPDATE editorial.contribution SET photo_status = 'failed' WHERE contribution.id = target;
        RETURN;
    END IF;
    RETURN QUERY
        UPDATE editorial.contribution_photo_upload q
        SET lease = p_lease, available_at = now() + interval '3 minutes', attempts = q.attempts + 1
        WHERE q.contribution_id = target
        RETURNING q.contribution_id, q.files;
END;
$$;

CREATE FUNCTION editorial.finish_contribution_photo_upload(p_id uuid, p_lease uuid, p_variants jsonb)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
BEGIN
    PERFORM 1 FROM editorial.contribution WHERE id = p_id AND photo_status = 'processing' FOR UPDATE;
    IF NOT FOUND THEN RETURN false; END IF;
    DELETE FROM editorial.contribution_photo_upload WHERE contribution_id = p_id AND lease = p_lease;
    IF NOT FOUND THEN RETURN false; END IF;
    IF p_variants IS NOT NULL THEN
        INSERT INTO editorial.contribution_photo (contribution_id, slot, size, width, height, digest, image)
        SELECT p_id, p.slot, p.size, p.width, p.height, p.digest, decode(p.image, 'base64')
        FROM jsonb_to_recordset(p_variants) AS p(slot smallint, size smallint, width smallint, height smallint, digest text, image text);
    END IF;
    UPDATE editorial.contribution SET photo_status = CASE WHEN p_variants IS NULL THEN 'failed' ELSE 'ready' END
    WHERE id = p_id;
    RETURN true;
END;
$$;

CREATE FUNCTION editorial.defer_contribution_photo_upload(p_id uuid, p_lease uuid)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
BEGIN
    PERFORM 1 FROM editorial.contribution WHERE id = p_id AND photo_status = 'processing' FOR UPDATE;
    IF NOT FOUND THEN RETURN false; END IF;
    UPDATE editorial.contribution_photo_upload
    SET lease = NULL, available_at = now() + interval '3 seconds', attempts = attempts - 1
    WHERE contribution_id = p_id AND lease = p_lease AND attempts > 0;
    RETURN FOUND;
END;
$$;

CREATE FUNCTION editorial.check_contribution_photo_decision()
RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog AS $$
BEGIN
    IF NEW.status = 'approved' AND (NEW.photo_status <> 'ready' OR
        (NEW.proposal->>'type' = 'photos' AND NOT EXISTS (
            SELECT 1 FROM editorial.contribution_photo WHERE contribution_id = NEW.id AND removed_at IS NULL
        ))) THEN
        RAISE EXCEPTION 'The proposed photos are not ready for approval'
            USING ERRCODE = '23514', CONSTRAINT = 'contribution_photos_not_ready';
    END IF;
    IF NEW.status = 'rejected' THEN
        DELETE FROM editorial.contribution_photo_upload WHERE contribution_id = NEW.id;
        DELETE FROM editorial.contribution_photo WHERE contribution_id = NEW.id;
        NEW.photo_status := 'ready';
    END IF;
    RETURN NEW;
END;
$$;

CREATE TRIGGER contribution_photo_decision
    BEFORE UPDATE OF status ON editorial.contribution
    FOR EACH ROW WHEN (OLD.status IS DISTINCT FROM NEW.status)
    EXECUTE FUNCTION editorial.check_contribution_photo_decision();

REVOKE ALL ON FUNCTION editorial.limit_contribution_photo_uploads(),
    editorial.claim_contribution_photo_upload(uuid),
    editorial.finish_contribution_photo_upload(uuid, uuid, jsonb),
    editorial.defer_contribution_photo_upload(uuid, uuid),
    editorial.check_contribution_photo_decision() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION editorial.claim_contribution_photo_upload(uuid),
    editorial.finish_contribution_photo_upload(uuid, uuid, jsonb),
    editorial.defer_contribution_photo_upload(uuid, uuid) TO places_intake;

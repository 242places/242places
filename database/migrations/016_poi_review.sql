ALTER TABLE editorial.point_of_interest ADD COLUMN revision integer NOT NULL DEFAULT 1 CHECK (revision > 0),
    ADD COLUMN withdrawn_at timestamptz;

CREATE TABLE editorial.poi_revision (
    poi_id uuid NOT NULL REFERENCES editorial.point_of_interest(id),
    revision integer NOT NULL,
    contribution_id uuid UNIQUE NOT NULL REFERENCES editorial.contribution(id),
    recorded_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (poi_id,revision)
);
REVOKE INSERT, UPDATE, DELETE ON editorial.poi_revision FROM places_editor;

-- Reuse staff authorization, retry and photo handling for proposals anchored to a parent.
ALTER FUNCTION editorial.save_staff_proposal(uuid,uuid,text,text,text,jsonb,jsonb) RENAME TO save_locality_proposal;
REVOKE EXECUTE ON FUNCTION editorial.save_locality_proposal(uuid,uuid,text,text,text,jsonb,jsonb) FROM places_editor;
CREATE FUNCTION editorial.save_staff_proposal(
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
        OR p_photos IS DISTINCT FROM '[]'::jsonb THEN
        RETURN QUERY SELECT 'invalid'::text,NULL::uuid; RETURN;
    END IF;
    INSERT INTO editorial.contribution(id,request_digest,payload_digest,tracking_digest,expires_at,revoked_at,proposal,staff_author_id)
        VALUES (p_id,p_request_digest,p_payload_digest,p_tracking_digest,now(),now(),p_proposal,p_actor)
        ON CONFLICT (request_digest) DO NOTHING;
    SELECT * INTO stored FROM editorial.contribution WHERE request_digest=p_request_digest;
    IF stored.staff_author_id=p_actor AND stored.proposal=p_proposal AND stored.payload_digest=p_payload_digest THEN
        RETURN QUERY SELECT 'saved'::text,stored.id;
    ELSE RETURN QUERY SELECT 'conflict'::text,NULL::uuid;
    END IF;
END $$;
REVOKE ALL ON FUNCTION editorial.save_staff_proposal(uuid,uuid,text,text,text,jsonb,jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION editorial.save_staff_proposal(uuid,uuid,text,text,text,jsonb,jsonb) TO places_editor;

-- The review transaction owns the row lock. A retry never repeats the status update.
CREATE FUNCTION editorial.apply_poi_review() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog AS $$
DECLARE
    payload jsonb := NEW.proposal;
    parent uuid := (payload->>'parentId')::uuid;
    category text := payload->>'category';
    target uuid;
    version integer;
BEGIN
    PERFORM 1 FROM editorial.administrative_unit WHERE id=parent AND archived_at IS NULL
        AND kind NOT IN ('country','department') FOR SHARE;
    IF NOT FOUND THEN RAISE EXCEPTION 'Invalid POI parent' USING ERRCODE='23514'; END IF;
    -- Serialize duplicate checks for one parent, including independent submissions.
    PERFORM pg_advisory_xact_lock(24250,hashtext(parent::text));
    IF payload->>'type'<>'withdraw-poi' AND EXISTS (
        SELECT FROM editorial.point_of_interest
        WHERE administrative_id=parent AND primary_category_code=category AND withdrawn_at IS NULL
          AND lower(btrim(name))=lower(btrim(payload->>'title'))
          AND (payload->>'type'='new-poi' OR id<>(payload->>'poiId')::uuid)
    ) THEN RAISE EXCEPTION 'Possible duplicate POI' USING ERRCODE='23505'; END IF;
    IF payload->>'type'='new-poi' THEN
        INSERT INTO editorial.place_identity DEFAULT VALUES RETURNING id INTO target;
        INSERT INTO editorial.point_of_interest(id,name,administrative_id,status,primary_category_code)
            VALUES(target,payload->>'title',parent,'approved',category) RETURNING revision INTO version;
    ELSE
        IF NEW.staff_author_id IS NULL THEN RAISE EXCEPTION 'Staff proposal required' USING ERRCODE='23514'; END IF;
        UPDATE editorial.point_of_interest SET name=payload->>'title', administrative_id=parent,
            primary_category_code=category, revision=revision+1,
            withdrawn_at=CASE WHEN payload->>'type'='withdraw-poi' THEN now() END
            WHERE id=(payload->>'poiId')::uuid AND revision=(payload->>'baseRevision')::integer AND withdrawn_at IS NULL
            RETURNING id,revision INTO target,version;
        IF NOT FOUND THEN RAISE EXCEPTION 'Stale POI revision' USING ERRCODE='23514'; END IF;
    END IF;
    INSERT INTO editorial.poi_revision(poi_id,revision,contribution_id) VALUES(target,version,NEW.id);
    INSERT INTO editorial.poi_evidence(poi_id,revision,fact,source_ref,observed_on)
        SELECT target,version,f,payload->>'source',(payload->>'observationDate')::date
        FROM unnest(ARRAY['name','administrative_id','category']) AS f;
    RETURN NEW;
END $$;

CREATE TRIGGER apply_poi_review AFTER UPDATE OF status ON editorial.contribution
    FOR EACH ROW WHEN (NEW.status='approved' AND OLD.status IN ('pending','changes-requested')
        AND NEW.proposal->>'type' IN ('new-poi','edit-poi','withdraw-poi'))
    EXECUTE FUNCTION editorial.apply_poi_review();

-- Keep previously applied migrations immutable. Use the same active-name check
-- for draft creation, approval and restoration. Imported homonyms are untouched.
CREATE FUNCTION editorial.active_locality_exists(parent uuid, kind_name text, key_name text, target uuid)
RETURNS boolean LANGUAGE plpgsql SET search_path=pg_catalog AS $$
BEGIN
    PERFORM pg_advisory_xact_lock(24252,hashtext(parent::text||kind_name||key_name));
    RETURN EXISTS (SELECT FROM editorial.administrative_unit
        WHERE parent_id=parent AND kind=kind_name AND id IS DISTINCT FROM target
          AND archived_at IS NULL AND editorial.locality_key(name)=key_name);
END $$;
REVOKE ALL ON FUNCTION editorial.active_locality_exists(uuid,text,text,uuid) FROM PUBLIC;

CREATE OR REPLACE FUNCTION editorial.guard_locality_name() RETURNS trigger
LANGUAGE plpgsql SET search_path=pg_catalog AS $$
DECLARE
    parent uuid;
    target uuid;
    kind_name text;
    key_name text;
BEGIN
    IF NEW.staff_author_id IS NULL OR NEW.proposal->>'type' NOT IN ('new-place','correction')
        OR (TG_OP='UPDATE' AND NEW.status <> 'approved') THEN RETURN NEW; END IF;
    key_name := editorial.locality_key(NEW.proposal->>'title');
    IF NEW.proposal->>'type'='correction' THEN
        target := (NEW.proposal->>'placeId')::uuid;
        SELECT parent_id,kind INTO parent,kind_name FROM editorial.administrative_unit
            WHERE id=target AND editorial.locality_key(name)<>key_name;
        IF NOT FOUND THEN RETURN NEW; END IF;
    ELSE
        parent := (NEW.proposal->>'parentId')::uuid;
        kind_name := NEW.proposal->>'placeKind';
    END IF;
    IF editorial.active_locality_exists(parent,kind_name,key_name,target) THEN
        RAISE unique_violation USING MESSAGE='Duplicate locality';
    END IF;
    RETURN NEW;
END $$;

CREATE OR REPLACE FUNCTION editorial.set_catalogue_archive(p_actor uuid, p_unit uuid, p_archived boolean)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE record editorial.administrative_unit%ROWTYPE;
BEGIN
    PERFORM 1 FROM editorial.staff_member
      WHERE id = p_actor AND revoked_at IS NULL AND 'publisher' = ANY(roles) FOR SHARE;
    IF NOT FOUND THEN RETURN 'forbidden'; END IF;
    PERFORM pg_advisory_xact_lock(24250, 3);
    SELECT * INTO record FROM editorial.administrative_unit WHERE id = p_unit FOR UPDATE;
    IF NOT FOUND THEN RETURN 'not-found'; END IF;
    IF record.kind = 'country' THEN RETURN 'protected'; END IF;
    IF (record.archived_at IS NOT NULL) = p_archived THEN RETURN 'saved'; END IF;
    IF p_archived AND EXISTS (
      SELECT 1 FROM editorial.administrative_unit WHERE parent_id = p_unit AND archived_at IS NULL
    ) THEN RETURN 'has-children'; END IF;
    IF NOT p_archived AND EXISTS (
      SELECT 1 FROM editorial.administrative_unit WHERE id = record.parent_id AND archived_at IS NOT NULL
    ) THEN RETURN 'parent-archived'; END IF;

    IF p_archived AND EXISTS (
      SELECT FROM editorial.point_of_interest WHERE administrative_id=p_unit AND withdrawn_at IS NULL
    ) THEN RETURN 'has-places'; END IF;
    IF NOT p_archived AND editorial.active_locality_exists(
      record.parent_id,record.kind,editorial.locality_key(record.name),p_unit
    ) THEN RETURN 'duplicate'; END IF;

    UPDATE editorial.administrative_unit SET archived_at = CASE WHEN p_archived THEN now() ELSE NULL END
      WHERE id = p_unit;
    INSERT INTO editorial.catalogue_archive_audit (unit_id, actor_id, archived) VALUES (p_unit, p_actor, p_archived);
    RETURN 'saved';
END;
$$;

CREATE OR REPLACE FUNCTION editorial.review_contribution(
    p_contribution uuid, p_actor uuid, p_decision text, p_reason text, p_revision integer, p_request uuid
) RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE
    item editorial.contribution%ROWTYPE;
    unit editorial.administrative_unit%ROWTYPE;
    result text;
    data jsonb;
BEGIN
    SELECT * INTO item FROM editorial.contribution WHERE id=p_contribution;
    data := item.proposal;
    -- submit_staff_poi locks the point before locking its pending contributions.
    -- Take that lock here before record_review touches the contribution row.
    IF p_decision='approve' AND data->>'type' IN ('edit-poi','withdraw-poi')
        AND item.status IN ('pending','changes-requested') AND item.staff_author_id IS NOT NULL THEN
        PERFORM 1 FROM editorial.point_of_interest WHERE id=(data->>'poiId')::uuid FOR UPDATE;
    END IF;
    IF p_decision='approve' AND item.staff_author_id IS NOT NULL
        AND data->>'type' IN ('new-place','correction') AND item.status IN ('pending','changes-requested') THEN
        IF item.staff_author_id=p_actor AND NOT EXISTS (SELECT FROM editorial.staff_member
            WHERE id=p_actor AND revoked_at IS NULL AND 'publisher'=ANY(roles)) THEN RETURN 'forbidden'; END IF;
        SELECT * INTO unit FROM editorial.administrative_unit
            WHERE id=coalesce(data->>'placeId',data->>'parentId')::uuid AND archived_at IS NULL FOR UPDATE;
        IF NOT FOUND THEN RETURN 'conflict'; END IF;
        IF data->>'type'='correction' AND unit.staff_revision<>coalesce((data->>'baseRevision')::integer,1)
            THEN RETURN 'conflict'; END IF;
        IF data->>'type'='new-place' AND data->>'placeKind' IS NULL THEN RETURN 'conflict'; END IF;
    END IF;
    result := editorial.record_review(p_contribution,p_actor,p_decision,p_reason,p_revision,p_request);
    IF result <> 'accepted' OR unit.id IS NULL THEN RETURN result; END IF;
    IF data->>'type'='new-place' THEN
        INSERT INTO editorial.place_identity VALUES (p_contribution);
        INSERT INTO editorial.administrative_unit(id,kind,name,parent_id,parent_kind,staff_description,staff_source)
            VALUES (p_contribution,data->>'placeKind',data->>'title',unit.id,unit.kind,data->>'description',data->>'source');
    ELSE
        UPDATE editorial.administrative_unit SET name=data->>'title', staff_description=data->>'description',
            staff_source=data->>'source', staff_revision=staff_revision+1 WHERE id=unit.id;
        UPDATE editorial.contribution SET status='superseded',revision=revision+1
            WHERE staff_author_id IS NOT NULL AND status IN ('pending','changes-requested')
            AND proposal->>'type'='correction' AND proposal->>'placeId'=unit.id::text;
    END IF;
    RETURN result;
EXCEPTION WHEN unique_violation OR check_violation OR foreign_key_violation THEN
    IF unit.id IS NULL THEN RAISE; END IF;
    RETURN 'conflict';
END $$;
REVOKE ALL ON FUNCTION editorial.review_contribution(uuid,uuid,text,text,integer,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION editorial.review_contribution(uuid,uuid,text,text,integer,uuid) TO places_editor;

CREATE OR REPLACE FUNCTION editorial.submit_staff_locality(
    actor uuid, ticket uuid, request_hash text, payload_hash text, tracking_hash text,
    payload jsonb, images jsonb, replacement text
) RETURNS TABLE(outcome text,draft_id uuid)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE
    publisher boolean;
    previous editorial.contribution%ROWTYPE;
    pending text;
    saved record;
BEGIN
    SELECT 'publisher'=ANY(roles) INTO publisher FROM editorial.staff_member
        WHERE id=actor AND revoked_at IS NULL AND roles && ARRAY['reviewer','publisher']::text[] FOR SHARE;
    IF NOT FOUND THEN RETURN QUERY SELECT 'forbidden'::text,NULL::uuid; RETURN; END IF;
    IF coalesce(payload->>'type','') NOT IN ('new-place','correction') THEN
        RETURN QUERY SELECT 'invalid'::text,NULL::uuid; RETURN;
    END IF;
    PERFORM pg_advisory_xact_lock(24251,hashtext(request_hash));
    SELECT * INTO previous FROM editorial.contribution WHERE request_digest=request_hash;
    IF FOUND THEN
        IF previous.staff_author_id=actor AND previous.payload_digest=payload_hash AND previous.proposal=payload THEN
            RETURN QUERY SELECT CASE WHEN previous.status IN ('approved','published') THEN 'applied'
                WHEN previous.status IN ('pending','changes-requested') THEN 'saved' ELSE 'conflict' END,previous.id;
        ELSE RETURN QUERY SELECT 'conflict'::text,NULL::uuid; END IF;
        RETURN;
    END IF;
    IF payload->>'type'='correction' THEN
        PERFORM 1 FROM editorial.administrative_unit WHERE id=(payload->>'placeId')::uuid
            AND staff_revision=coalesce((payload->>'baseRevision')::integer,1) AND archived_at IS NULL FOR UPDATE;
        IF NOT FOUND THEN RETURN QUERY SELECT 'conflict'::text,NULL::uuid; RETURN; END IF;
        SELECT string_agg(id::text||':'||revision,',' ORDER BY id) INTO pending FROM (
            SELECT id,revision FROM editorial.contribution WHERE status IN ('pending','changes-requested')
                AND staff_author_id IS NOT NULL AND proposal->>'placeId'=payload->>'placeId' AND proposal->>'type'='correction'
                ORDER BY id FOR UPDATE
        ) AS current_changes;
        IF coalesce(pending,'') IS DISTINCT FROM replacement OR (pending IS NOT NULL AND NOT publisher) THEN
            RETURN QUERY SELECT 'conflict'::text,NULL::uuid; RETURN;
        END IF;
    ELSIF NOT EXISTS (SELECT FROM editorial.administrative_unit WHERE id=(payload->>'parentId')::uuid AND archived_at IS NULL)
    THEN
        RETURN QUERY SELECT 'invalid'::text,NULL::uuid; RETURN;
    END IF;
    SELECT * INTO saved FROM editorial.save_locality_proposal(actor,ticket,request_hash,payload_hash,tracking_hash,payload,images);
    IF saved.outcome='saved' AND publisher THEN
        IF editorial.review_contribution(saved.draft_id,actor,'approve','',1,ticket)<>'accepted' THEN
            RAISE EXCEPTION 'Could not apply staff change' USING ERRCODE='23514';
        END IF;
        RETURN QUERY SELECT 'applied'::text,saved.draft_id;
    ELSE RETURN QUERY SELECT saved.outcome,saved.draft_id; END IF;
EXCEPTION WHEN unique_violation OR check_violation OR foreign_key_violation THEN
    RETURN QUERY SELECT 'conflict'::text,NULL::uuid;
END $$;
REVOKE ALL ON FUNCTION editorial.submit_staff_locality(uuid,uuid,text,text,text,jsonb,jsonb,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION editorial.submit_staff_locality(uuid,uuid,text,text,text,jsonb,jsonb,text) TO places_editor;

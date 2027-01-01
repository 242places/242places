-- A retired record keeps its identity, proposals and evidence, but no live category links.
ALTER TABLE editorial.point_of_interest DROP CONSTRAINT point_of_interest_check,
    ADD CHECK (status <> 'approved' OR withdrawn_at IS NOT NULL OR primary_category_code IS NOT NULL);
ALTER TABLE editorial.contribution DROP CONSTRAINT contribution_status_check,
    ADD CHECK (status IN ('pending','changes-requested','approved','rejected','published','superseded'));
ALTER TABLE editorial.contribution_decision DROP CONSTRAINT contribution_decision_reason_check,
    ADD CHECK (length(reason)<=1000 AND (decision='approve' OR btrim(reason)<>''));

CREATE OR REPLACE FUNCTION editorial.review_contribution(
    p_contribution uuid, p_actor uuid, p_decision text, p_reason text, p_revision integer, p_request uuid
) RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog
AS $$
DECLARE
    current_status text;
    current_revision integer;
    previous editorial.contribution_decision%ROWTYPE;
    next_status text;
BEGIN
    PERFORM 1 FROM editorial.staff_member
        WHERE id = p_actor AND revoked_at IS NULL
          AND roles && ARRAY['reviewer', 'publisher']::text[];
    IF NOT FOUND THEN RETURN 'forbidden'; END IF;

    next_status := CASE p_decision
        WHEN 'request-changes' THEN 'changes-requested'
        WHEN 'reject' THEN 'rejected'
        WHEN 'approve' THEN 'approved'
    END;
    IF next_status IS NULL OR p_reason IS NULL OR char_length(p_reason)>1000
       OR (p_decision <> 'approve' AND btrim(p_reason)='')
       OR p_revision IS NULL OR p_revision <= 0 OR p_request IS NULL THEN RETURN 'invalid'; END IF;

    IF p_decision='approve' AND EXISTS (
        SELECT FROM editorial.contribution c JOIN editorial.staff_member s ON s.id=c.staff_author_id
        WHERE c.id=p_contribution AND s.id=p_actor AND NOT ('publisher'=ANY(s.roles))
          AND c.proposal->>'type' IN ('new-poi','edit-poi','withdraw-poi')
    ) THEN RETURN 'forbidden'; END IF;

    SELECT status, revision INTO current_status, current_revision
        FROM editorial.contribution WHERE id = p_contribution FOR UPDATE;
    IF NOT FOUND THEN RETURN 'not-found'; END IF;

    SELECT * INTO previous FROM editorial.contribution_decision
        WHERE contribution_id = p_contribution AND request_id = p_request;
    IF FOUND THEN
        IF previous.actor_id = p_actor AND previous.decision = p_decision AND
           previous.reason = p_reason AND previous.base_revision = p_revision THEN RETURN 'accepted'; END IF;
        RETURN 'conflict';
    END IF;
    IF current_revision <> p_revision OR current_status NOT IN ('pending', 'changes-requested') THEN
        RETURN 'conflict';
    END IF;

    INSERT INTO editorial.contribution_decision (contribution_id, actor_id, request_id, base_revision, decision, reason)
        VALUES (p_contribution, p_actor, p_request, p_revision, p_decision, p_reason);
    UPDATE editorial.contribution SET status = next_status, revision = revision + 1 WHERE id = p_contribution;
    RETURN 'accepted';
END;
$$;


CREATE FUNCTION editorial.retire_poi_links() RETURNS trigger
LANGUAGE plpgsql SET search_path=pg_catalog AS $$
BEGIN
    IF NEW.withdrawn_at IS NOT NULL THEN
        DELETE FROM editorial.poi_secondary_category WHERE poi_id=NEW.id;
        NEW.primary_category_code := NULL;
    END IF;
    RETURN NEW;
END $$;
CREATE TRIGGER retire_poi_links BEFORE UPDATE OF withdrawn_at ON editorial.point_of_interest
    FOR EACH ROW EXECUTE FUNCTION editorial.retire_poi_links();

CREATE FUNCTION editorial.close_stale_poi_proposals() RETURNS trigger
LANGUAGE plpgsql SET search_path=pg_catalog AS $$
BEGIN
    UPDATE editorial.contribution SET status='superseded',revision=revision+1
        WHERE status IN ('pending','changes-requested')
        AND proposal->>'type' IN ('edit-poi','withdraw-poi')
        AND proposal->>'poiId'=NEW.id::text
        AND (NEW.withdrawn_at IS NOT NULL OR proposal->>'baseRevision'<>NEW.revision::text);
    RETURN NEW;
END $$;
CREATE TRIGGER close_stale_poi_proposals AFTER UPDATE OF revision,withdrawn_at ON editorial.point_of_interest
    FOR EACH ROW EXECUTE FUNCTION editorial.close_stale_poi_proposals();

UPDATE editorial.point_of_interest SET withdrawn_at=withdrawn_at WHERE withdrawn_at IS NOT NULL;
UPDATE editorial.contribution c SET status='superseded',revision=c.revision+1
    FROM editorial.point_of_interest p WHERE c.status IN ('pending','changes-requested')
    AND c.proposal->>'type' IN ('edit-poi','withdraw-poi')
    AND c.proposal->>'poiId'=p.id::text AND c.proposal->>'baseRevision'<>p.revision::text;

CREATE INDEX pending_poi_changes ON editorial.contribution ((proposal->>'poiId'))
    WHERE status IN ('pending','changes-requested');

-- The client confirms the exact pending revisions it has seen. Lock the place
-- before comparing so competing staff saves cannot both pass the check.
CREATE FUNCTION editorial.submit_staff_poi(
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
    IF coalesce(payload->>'type','') NOT IN ('new-poi','edit-poi','withdraw-poi') THEN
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
    IF payload->>'type'<>'new-poi' THEN
        PERFORM 1 FROM editorial.point_of_interest WHERE id=(payload->>'poiId')::uuid
            AND revision=(payload->>'baseRevision')::integer AND withdrawn_at IS NULL AND status='approved' FOR UPDATE;
        IF NOT FOUND THEN RETURN QUERY SELECT 'conflict'::text,NULL::uuid; RETURN; END IF;
        SELECT string_agg(id::text||':'||revision,',' ORDER BY id) INTO pending FROM (
            SELECT id,revision FROM editorial.contribution WHERE status IN ('pending','changes-requested')
                AND proposal->>'poiId'=payload->>'poiId' AND proposal->>'type' IN ('edit-poi','withdraw-poi')
                ORDER BY id FOR UPDATE
        ) AS current_changes;
        IF coalesce(pending,'') IS DISTINCT FROM replacement OR (pending IS NOT NULL AND NOT publisher) THEN
            RETURN QUERY SELECT 'conflict'::text,NULL::uuid; RETURN;
        END IF;
    END IF;
    SELECT * INTO saved FROM editorial.save_staff_proposal(actor,ticket,request_hash,payload_hash,tracking_hash,payload,images);
    IF saved.outcome='saved' AND publisher THEN
        IF editorial.review_contribution(saved.draft_id,actor,'approve','',1,ticket)<>'accepted' THEN
            RAISE EXCEPTION 'Could not apply staff change' USING ERRCODE='23514';
        END IF;
        RETURN QUERY SELECT 'applied'::text,saved.draft_id;
    ELSE RETURN QUERY SELECT saved.outcome,saved.draft_id; END IF;
EXCEPTION WHEN unique_violation OR check_violation OR foreign_key_violation THEN
    RETURN QUERY SELECT 'conflict'::text,NULL::uuid;
END $$;
REVOKE ALL ON FUNCTION editorial.submit_staff_poi(uuid,uuid,text,text,text,jsonb,jsonb,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION editorial.submit_staff_poi(uuid,uuid,text,text,text,jsonb,jsonb,text) TO places_editor;

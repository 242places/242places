CREATE TABLE editorial.contribution_decision (
    contribution_id uuid NOT NULL REFERENCES editorial.contribution (id),
    actor_id uuid NOT NULL REFERENCES editorial.staff_member (id),
    request_id uuid NOT NULL,
    base_revision integer NOT NULL CHECK (base_revision > 0),
    decision text NOT NULL CHECK (decision IN ('request-changes', 'reject', 'approve')),
    reason text NOT NULL CHECK (char_length(btrim(reason)) BETWEEN 1 AND 1000),
    created_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (contribution_id, request_id),
    UNIQUE (contribution_id, base_revision)
);

REVOKE INSERT, UPDATE, DELETE ON editorial.contribution_decision FROM places_editor;
REVOKE INSERT, UPDATE, DELETE ON editorial.contribution FROM places_editor;

CREATE FUNCTION editorial.review_contribution(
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
    IF next_status IS NULL OR p_reason IS NULL OR char_length(btrim(p_reason)) NOT BETWEEN 1 AND 1000
       OR p_revision IS NULL OR p_revision <= 0 OR p_request IS NULL THEN RETURN 'invalid'; END IF;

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

REVOKE ALL ON FUNCTION editorial.review_contribution(uuid, uuid, text, text, integer, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION editorial.review_contribution(uuid, uuid, text, text, integer, uuid) TO places_editor;

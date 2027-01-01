-- Compare names without changing the spelling recorded for display.
CREATE FUNCTION editorial.locality_key(value text) RETURNS text
LANGUAGE sql IMMUTABLE STRICT SET search_path=pg_catalog AS $$
    SELECT lower(btrim(regexp_replace(
        regexp_replace(normalize(value, NFD), '[̀-ͯ]', '', 'g'),
        '[[:space:]  ]+', ' ', 'g')))
$$;
CREATE INDEX locality_name_lookup ON editorial.administrative_unit
    (parent_id,kind,editorial.locality_key(name));

CREATE FUNCTION editorial.guard_locality_name() RETURNS trigger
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
    -- Serialize concurrent approvals without imposing uniqueness on imported homonyms.
    PERFORM pg_advisory_xact_lock(24252,hashtext(parent::text||kind_name||key_name));
    IF EXISTS (SELECT FROM editorial.administrative_unit
        WHERE parent_id=parent AND kind=kind_name AND id IS DISTINCT FROM target
        AND editorial.locality_key(name)=key_name) THEN
        RAISE unique_violation USING MESSAGE='Duplicate locality';
    END IF;
    RETURN NEW;
END $$;
CREATE TRIGGER guard_locality_name BEFORE INSERT OR UPDATE OF status ON editorial.contribution
    FOR EACH ROW EXECUTE FUNCTION editorial.guard_locality_name();

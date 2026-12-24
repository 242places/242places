ALTER TABLE editorial.administrative_unit ADD COLUMN archived_at timestamptz;
REVOKE UPDATE ON editorial.administrative_unit FROM places_editor;
GRANT UPDATE (kind, name, parent_id, parent_kind, attributes, issues)
    ON editorial.administrative_unit TO places_editor;

CREATE TABLE editorial.catalogue_archive_audit (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    unit_id uuid NOT NULL REFERENCES editorial.administrative_unit(id),
    actor_id uuid NOT NULL REFERENCES editorial.staff_member(id),
    archived boolean NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now()
);
REVOKE INSERT, UPDATE, DELETE ON editorial.catalogue_archive_audit FROM places_editor;

CREATE FUNCTION editorial.set_catalogue_archive(p_actor uuid, p_unit uuid, p_archived boolean)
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

    UPDATE editorial.administrative_unit SET archived_at = CASE WHEN p_archived THEN now() ELSE NULL END
      WHERE id = p_unit;
    INSERT INTO editorial.catalogue_archive_audit (unit_id, actor_id, archived) VALUES (p_unit, p_actor, p_archived);
    RETURN 'saved';
END;
$$;

REVOKE ALL ON FUNCTION editorial.set_catalogue_archive(uuid, uuid, boolean) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION editorial.set_catalogue_archive(uuid, uuid, boolean) TO places_editor;

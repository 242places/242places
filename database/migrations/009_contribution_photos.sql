CREATE TABLE editorial.contribution_photo (
    contribution_id uuid NOT NULL REFERENCES editorial.contribution (id) ON DELETE CASCADE,
    slot smallint NOT NULL CHECK (slot BETWEEN 1 AND 3),
    size smallint NOT NULL CHECK (size IN (384, 768, 1280)),
    width smallint NOT NULL CHECK (width BETWEEN 1 AND size),
    height smallint NOT NULL CHECK (height BETWEEN 1 AND size),
    digest text NOT NULL CHECK (digest ~ '^[a-f0-9]{64}$'),
    image bytea NOT NULL CHECK (octet_length(image) BETWEEN 1 AND 4194304),
    consent text NOT NULL DEFAULT 'own-photo-cc0-v1' CHECK (consent = 'own-photo-cc0-v1'),
    removed_at timestamptz,
    PRIMARY KEY (contribution_id, slot, size)
);

REVOKE INSERT, UPDATE, DELETE ON editorial.contribution_photo FROM places_editor;
GRANT INSERT (contribution_id, slot, size, width, height, digest, image)
    ON editorial.contribution_photo TO places_intake;

CREATE FUNCTION editorial.set_contribution_photo_removed(
    p_contribution uuid, p_actor uuid, p_slot smallint, p_removed boolean, p_revision integer
) RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE
    current_status text;
    current_revision integer;
    is_removed boolean;
BEGIN
    PERFORM 1 FROM editorial.staff_member
        WHERE id = p_actor AND revoked_at IS NULL AND roles && ARRAY['reviewer', 'publisher']::text[];
    IF NOT FOUND THEN RETURN 'forbidden'; END IF;

    SELECT status, revision INTO current_status, current_revision
        FROM editorial.contribution WHERE id = p_contribution FOR UPDATE;
    IF NOT FOUND THEN RETURN 'not-found'; END IF;

    SELECT removed_at IS NOT NULL INTO is_removed FROM editorial.contribution_photo
        WHERE contribution_id = p_contribution AND slot = p_slot ORDER BY size LIMIT 1;
    IF NOT FOUND THEN RETURN 'not-found'; END IF;
    IF current_status NOT IN ('pending', 'changes-requested') THEN RETURN 'conflict'; END IF;
    IF is_removed = p_removed AND current_revision IN (p_revision, p_revision + 1) THEN RETURN 'accepted'; END IF;
    IF current_revision <> p_revision THEN RETURN 'conflict'; END IF;

    UPDATE editorial.contribution_photo SET removed_at = CASE WHEN p_removed THEN now() ELSE NULL END
        WHERE contribution_id = p_contribution AND slot = p_slot;
    UPDATE editorial.contribution SET revision = revision + 1 WHERE id = p_contribution;
    RETURN 'accepted';
END;
$$;

REVOKE ALL ON FUNCTION editorial.set_contribution_photo_removed(uuid, uuid, smallint, boolean, integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION editorial.set_contribution_photo_removed(uuid, uuid, smallint, boolean, integer) TO places_editor;

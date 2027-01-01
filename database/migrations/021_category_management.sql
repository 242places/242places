-- Keep the code stable across translations and all historical editions.
CREATE FUNCTION editorial.rename_poi_category(actor uuid, slug text, locale text, label text)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
BEGIN
    PERFORM 1 FROM editorial.staff_member WHERE id=actor AND revoked_at IS NULL AND 'publisher'=ANY(roles) FOR SHARE;
    IF NOT FOUND THEN RETURN 'forbidden'; END IF;
    IF locale IS NULL OR locale NOT IN ('fr','en') OR label IS NULL OR length(btrim(label)) NOT BETWEEN 1 AND 100 THEN
        RETURN 'invalid';
    END IF;
    UPDATE editorial.poi_category SET
        label_fr=CASE WHEN locale='fr' THEN btrim(label) ELSE label_fr END,
        label_en=CASE WHEN locale='en' THEN btrim(label) ELSE label_en END
        WHERE code=slug;
    RETURN CASE WHEN FOUND THEN 'updated' ELSE 'missing' END;
END $$;

CREATE FUNCTION editorial.delete_poi_category(actor uuid, slug text)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
BEGIN
    PERFORM 1 FROM editorial.staff_member WHERE id=actor AND revoked_at IS NULL AND 'publisher'=ANY(roles) FOR SHARE;
    IF NOT FOUND THEN RETURN 'forbidden'; END IF;
    -- Pending proposals refer to codes in JSON, outside the two foreign keys.
    LOCK TABLE editorial.contribution IN SHARE MODE;
    IF EXISTS (SELECT FROM editorial.contribution WHERE status IN ('pending','changes-requested')
        AND (proposal->>'category'=slug OR (proposal->'secondaryCategories') ? slug)) THEN
        RETURN 'in-use';
    END IF;
    BEGIN
        DELETE FROM editorial.poi_category WHERE code=slug;
        RETURN CASE WHEN FOUND THEN 'deleted' ELSE 'missing' END;
    EXCEPTION WHEN foreign_key_violation THEN RETURN 'in-use';
    END;
END $$;

REVOKE ALL ON FUNCTION editorial.rename_poi_category(uuid,text,text,text), editorial.delete_poi_category(uuid,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION editorial.rename_poi_category(uuid,text,text,text), editorial.delete_poi_category(uuid,text) TO places_editor;

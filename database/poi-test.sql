BEGIN;

DO $$
DECLARE
    nation uuid := '00000000-0000-4000-8000-000000000101';
    department uuid := '00000000-0000-4000-8000-000000000102';
    commune uuid := '00000000-0000-4000-8000-000000000103';
    clinic uuid := '00000000-0000-4000-8000-000000000104';
    old_point uuid;
    new_point uuid;
    plan json;
BEGIN
    IF to_regclass('editorial.point_of_interest') IS NULL THEN
        RAISE EXCEPTION 'Expected the migrated POI tables';
    END IF;
    IF (SELECT count(*) FROM editorial.poi_category WHERE code IN ('market', 'clinic', 'restaurant')
        AND btrim(label_fr) <> '' AND btrim(label_en) <> '') <> 3 THEN
        RAISE EXCEPTION 'Expected three bilingual POI categories';
    END IF;
    IF EXISTS (SELECT 1 FROM editorial.point_of_interest) THEN RAISE EXCEPTION 'Expected empty POI tables'; END IF;
    IF (SELECT count(*) FROM editorial.poi_category WHERE (code, label_en, label_fr) IN (
        ('hospital', 'Hospital', 'Hôpital'), ('post-office', 'Post office', 'Bureau de poste')
    )) <> 2 THEN
        RAISE EXCEPTION 'Hospitals and post offices need distinct bilingual categories';
    END IF;
    INSERT INTO editorial.place_identity VALUES (nation), (department), (commune), (clinic);
    INSERT INTO editorial.administrative_unit (id, kind, name, parent_id, parent_kind) VALUES
        (nation, 'country', 'Test country', NULL, NULL),
        (department, 'department', 'Test department', nation, 'country'),
        (commune, 'commune', 'Test commune', department, 'department');

    BEGIN
        INSERT INTO editorial.point_of_interest (id, name, administrative_id, status)
            VALUES (clinic, 'Test clinic', commune, 'approved');
        RAISE EXCEPTION 'An approved POI requires a primary category';
    EXCEPTION WHEN check_violation THEN NULL;
    END;
    BEGIN
        INSERT INTO editorial.point_of_interest (id, name, administrative_id, primary_category_code)
            VALUES (clinic, 'Test clinic', clinic, 'clinic');
        RAISE EXCEPTION 'An unknown administrative anchor was accepted';
    EXCEPTION WHEN foreign_key_violation THEN NULL;
    END;
    INSERT INTO editorial.point_of_interest (id, name, administrative_id, status, primary_category_code)
        VALUES (clinic, 'Test clinic', commune, 'approved', 'clinic');
    IF (SELECT address IS NULL FROM editorial.point_of_interest WHERE id = clinic) IS NOT TRUE
        OR EXISTS (SELECT 1 FROM editorial.geographic_observation WHERE poi_id = clinic) THEN
        RAISE EXCEPTION 'A known commune, unknown address and absent point must be representable';
    END IF;
    INSERT INTO editorial.poi_secondary_category VALUES (clinic, 'market', 'clinic');
    DECLARE
        actor uuid := gen_random_uuid();
    BEGIN
        INSERT INTO editorial.staff_member(id,email,roles) VALUES(actor,'categories@example.test','{publisher}');
        IF editorial.delete_poi_category(gen_random_uuid(),'market') <> 'forbidden'
           OR editorial.delete_poi_category(actor,'clinic') <> 'in-use'
           OR editorial.delete_poi_category(actor,'market') <> 'in-use'
           OR NOT EXISTS (SELECT FROM editorial.poi_secondary_category WHERE poi_id=clinic) THEN
            RAISE EXCEPTION 'Category deletion must preserve primary and secondary links';
        END IF;
        IF editorial.add_poi_category(actor,'local-fixture','Test','Test') <> 'created' THEN RAISE EXCEPTION 'Creation failed'; END IF;
        IF editorial.rename_poi_category(actor,'local-fixture','fr','Essai') <> 'updated' THEN RAISE EXCEPTION 'Rename rejected'; END IF;
        IF (SELECT label_fr FROM editorial.poi_category WHERE code='local-fixture') <> 'Essai' THEN
            RAISE EXCEPTION 'Rename failed';
        END IF;
        INSERT INTO editorial.contribution(id,request_digest,payload_digest,tracking_digest,expires_at,proposal)
        VALUES(gen_random_uuid(),repeat('a',64),repeat('b',64),repeat('c',64),now(),
            '{"type":"new-poi","category":"local-fixture","secondaryCategories":["restaurant"]}');
        IF editorial.delete_poi_category(actor,'local-fixture') <> 'in-use'
           OR editorial.delete_poi_category(actor,'restaurant') <> 'in-use' THEN
            RAISE EXCEPTION 'Pending proposal codes must remain available';
        END IF;
        DELETE FROM editorial.contribution WHERE request_digest=repeat('a',64);
        IF editorial.delete_poi_category(actor,'local-fixture') <> 'deleted' THEN RAISE EXCEPTION 'Delete rejected'; END IF;
        IF EXISTS (SELECT FROM editorial.poi_category WHERE code='local-fixture') THEN
            RAISE EXCEPTION 'Unused category must be removable';
        END IF;
    END;

    INSERT INTO editorial.poi_evidence (poi_id, revision, fact, source_ref, private_notes)
        VALUES (clinic, 1, 'name', 'test register', 'internal only');
    IF NOT EXISTS (SELECT FROM editorial.poi_evidence WHERE poi_id = clinic AND revision = 1
        AND fact = 'name' AND reuse_decision = 'withheld' AND public_credit IS NULL) THEN
        RAISE EXCEPTION 'Approving the POI must not clear its evidence for reuse';
    END IF;
    INSERT INTO editorial.poi_evidence (poi_id, revision, fact, source_ref, observed_on, reuse_decision, public_credit)
        VALUES (clinic, 2, 'name', 'test register', DATE '2026-01-01', 'approved', 'Test registry'),
               (clinic, 2, 'administrative_id', 'test register', NULL, 'withheld', NULL);
    IF has_table_privilege('places_reader', 'editorial.poi_evidence', 'SELECT')
       OR has_table_privilege('places_editor', 'editorial.poi_evidence', 'UPDATE,DELETE') THEN
        RAISE EXCEPTION 'Private evidence must stay private and historical decisions must be preserved';
    END IF;
    BEGIN
        INSERT INTO editorial.poi_evidence (poi_id, revision, fact, source_ref, reuse_decision, public_credit)
            VALUES (clinic, 3, 'name', 'test register', 'approved', '  ');
        RAISE EXCEPTION 'Approved evidence without attribution was accepted';
    EXCEPTION WHEN check_violation THEN NULL;
    END;
    BEGIN
        INSERT INTO editorial.poi_evidence (poi_id, revision, fact, source_ref)
            VALUES (clinic, 3, 'address', '  ');
        RAISE EXCEPTION 'Blank evidence source was accepted';
    EXCEPTION WHEN check_violation THEN NULL;
    END;
    BEGIN
        INSERT INTO editorial.poi_evidence (poi_id, revision, fact, source_ref)
            VALUES (commune, 1, 'name', 'test register');
        RAISE EXCEPTION 'Evidence attached to a non-POI identity';
    EXCEPTION WHEN foreign_key_violation THEN NULL;
    END;
    BEGIN
        INSERT INTO editorial.poi_secondary_category VALUES (clinic, 'clinic', 'clinic');
        RAISE EXCEPTION 'The primary category must not be a secondary category';
    EXCEPTION WHEN check_violation THEN NULL;
    END;
    BEGIN
        UPDATE editorial.point_of_interest SET primary_category_code = 'market' WHERE id = clinic;
        RAISE EXCEPTION 'A secondary category cannot also become primary';
    EXCEPTION WHEN check_violation THEN NULL;
    END;

    BEGIN
        INSERT INTO editorial.geographic_observation (administrative_id, poi_id, role, revision, source_key, provenance)
            VALUES (commune, clinic, 'centre', 1, 'test-source', '{"locator":"test page"}');
        RAISE EXCEPTION 'An observation must have exactly one target';
    EXCEPTION WHEN check_violation THEN NULL;
    END;
    BEGIN
        INSERT INTO editorial.geographic_observation (administrative_id, role, revision, source_key, provenance, boundary)
            VALUES (commune, 'boundary', 1, 'test-source', '{"locator":"test page"}',
                ST_GeomFromText('POLYGON((15 -4,16 -5,16 -4,15 -5,15 -4))', 4326));
        RAISE EXCEPTION 'A self-intersecting boundary was accepted';
    EXCEPTION WHEN check_violation THEN NULL;
    END;
    INSERT INTO editorial.geographic_observation (administrative_id, role, revision, source_key, provenance, boundary)
        VALUES (commune, 'boundary', 1, 'test-source', '{"locator":"test page"}',
            ST_GeomFromText('POLYGON((15 -4,16 -4,16 -5,15 -5,15 -4))', 4326));

    INSERT INTO editorial.geographic_observation (poi_id, role, revision, source_key, provenance, point, is_current)
        VALUES (clinic, 'centre', 1, 'test-source', '{"locator":"test page 1"}', ST_SetSRID(ST_Point(15.25, -4.25), 4326), true)
        RETURNING id INTO old_point;
    UPDATE editorial.geographic_observation SET is_current = false WHERE id = old_point;
    INSERT INTO editorial.geographic_observation (poi_id, role, revision, source_key, provenance, point, is_current)
        VALUES (clinic, 'centre', 2, 'test-source', '{"locator":"test page 2"}', ST_SetSRID(ST_Point(15.30, -4.30), 4326), true)
        RETURNING id INTO new_point;
    IF (SELECT ST_X(point) FROM editorial.geographic_observation WHERE id = old_point AND NOT is_current) IS DISTINCT FROM 15.25
        OR (SELECT id FROM editorial.geographic_observation WHERE poi_id = clinic AND is_current) IS DISTINCT FROM new_point THEN
        RAISE EXCEPTION 'Replacing the current point must preserve the previous observation';
    END IF;
    BEGIN
        INSERT INTO editorial.geographic_observation (poi_id, role, revision, source_key, provenance, is_current)
            VALUES (clinic, 'centre', 3, 'test-source', '{"locator":"test page 3"}', true);
        RAISE EXCEPTION 'Two current observations for the same role were allowed';
    EXCEPTION WHEN unique_violation THEN NULL;
    END;

    -- Small synthetic fixture: discourage a sequential scan to prove that this spatial predicate is indexable.
    PERFORM set_config('enable_seqscan', 'off', true);
    EXECUTE 'EXPLAIN (FORMAT JSON) SELECT id FROM editorial.geographic_observation
        WHERE is_current AND point && ST_MakeEnvelope(15.2, -4.4, 15.4, -4.2, 4326)' INTO plan;
    IF plan::text NOT LIKE '%geographic_observation_current_point%' THEN
        RAISE EXCEPTION 'Expected the current-point spatial index: %', plan;
    END IF;
END $$;

ROLLBACK;

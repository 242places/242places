CREATE OR REPLACE FUNCTION editorial.apply_poi_review() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog AS $$
DECLARE
    payload jsonb := NEW.proposal;
    parent uuid := (payload->>'parentId')::uuid;
    category text := payload->>'category';
    pos jsonb := payload->'location';
    observed uuid;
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
        -- Remove old links before a secondary category can become the primary one.
        PERFORM 1 FROM editorial.point_of_interest WHERE id=(payload->>'poiId')::uuid
            AND revision=(payload->>'baseRevision')::integer AND withdrawn_at IS NULL FOR UPDATE;
        IF NOT FOUND THEN RAISE EXCEPTION 'Stale POI revision' USING ERRCODE='23514'; END IF;
        DELETE FROM editorial.poi_secondary_category WHERE poi_id=(payload->>'poiId')::uuid;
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
    UPDATE editorial.geographic_observation SET is_current=false
        WHERE poi_id=target AND role IN ('centre','entrance') AND is_current;
    IF payload->>'type'='withdraw-poi' THEN RETURN NEW; END IF;

    UPDATE editorial.point_of_interest SET address=payload->>'address' WHERE id=target;
    IF payload ? 'address' THEN
        INSERT INTO editorial.poi_evidence(poi_id,revision,fact,source_ref,observed_on)
            VALUES(target,version,'address',payload->>'source',(payload->>'observationDate')::date);
    END IF;
    INSERT INTO editorial.poi_secondary_category(poi_id,category_code,primary_category_key)
        SELECT target,code,category FROM jsonb_array_elements_text(payload->'secondaryCategories') AS item(code);

    IF pos IS NOT NULL THEN
        IF jsonb_typeof(pos->'longitude') IS DISTINCT FROM 'number'
           OR jsonb_typeof(pos->'latitude') IS DISTINCT FROM 'number'
           OR coalesce(pos->>'role','') NOT IN ('centre','entrance')
           OR abs((pos->>'longitude')::numeric)>180 OR abs((pos->>'latitude')::numeric)>90
        THEN RAISE EXCEPTION 'Invalid POI coordinates' USING ERRCODE='23514'; END IF;
        INSERT INTO editorial.geographic_observation(poi_id,role,revision,source_key,provenance,point,is_current)
        VALUES (target,pos->>'role',version,payload->>'source',
                jsonb_build_object('contribution',NEW.id),
                public.ST_SetSRID(public.ST_MakePoint((pos->>'longitude')::float8,(pos->>'latitude')::float8),4326),true)
        RETURNING id INTO observed;
        INSERT INTO editorial.poi_evidence(poi_id,revision,fact,source_ref,observed_on)
            VALUES(target,version,'position',observed::text,(payload->>'observationDate')::date);
    END IF;
    RETURN NEW;
END $$;

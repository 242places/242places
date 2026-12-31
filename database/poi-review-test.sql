BEGIN;
DO $$
DECLARE
    actor uuid;
    nation uuid := gen_random_uuid();
    dept uuid := gen_random_uuid();
    city uuid := gen_random_uuid();
    ticket uuid := gen_random_uuid();
    attempt uuid := gen_random_uuid();
    place uuid;
    proposal jsonb;
    images jsonb := jsonb_build_array(jsonb_build_object('slot',1,'size',384,'width',1,'height',1,'digest',repeat('a',64),'image','YQ=='));
BEGIN
    INSERT INTO editorial.staff_member(email,roles) VALUES ('poi@example.test',ARRAY['reviewer']) RETURNING id INTO actor;
    INSERT INTO editorial.place_identity VALUES (nation),(dept),(city);
    INSERT INTO editorial.administrative_unit(id,kind,name,parent_id,parent_kind) VALUES
        (nation,'country','Test',NULL,NULL),(dept,'department','Test',nation,'country'),(city,'commune','Test',dept,'department');
    IF NOT EXISTS (SELECT FROM editorial.poi_category WHERE code='hotel' AND label_fr='Hôtel')
        THEN RAISE EXCEPTION 'Hotel category missing'; END IF;
    IF (SELECT count(google_type) FROM editorial.poi_category) <> 478 OR
        NOT EXISTS (SELECT FROM editorial.poi_category WHERE code='post-office' AND google_type='post_office')
        THEN RAISE EXCEPTION 'Expected complete type mappings and stable codes'; END IF;
    IF editorial.add_poi_category(actor,'local-test','Test local','Local test') <> 'forbidden'
        THEN RAISE EXCEPTION 'Reviewer created category'; END IF;
    UPDATE editorial.staff_member SET roles=ARRAY['publisher'] WHERE id=actor;
    IF editorial.add_poi_category(actor,'local-test','Test local','Local test') <> 'created'
        THEN RAISE EXCEPTION 'Publisher cannot create category'; END IF;
    IF editorial.add_poi_category(actor,'local-test','Changed','Changed') <> 'conflict'
        THEN RAISE EXCEPTION 'Duplicate overwrote category'; END IF;
    proposal := jsonb_build_object('type','new-poi','parentId',city,'title','Test market','category','market','source','Test register');
    IF (SELECT outcome FROM editorial.save_staff_proposal(actor,ticket,repeat('a',64),repeat('b',64),repeat('c',64),proposal,images)) <> 'saved'
        THEN RAISE EXCEPTION 'Staff cannot propose a market with a photo'; END IF;
    PERFORM editorial.save_staff_proposal(actor,gen_random_uuid(),repeat('a',64),repeat('b',64),repeat('c',64),proposal,images);
    IF (SELECT count(*) FROM editorial.contribution_photo WHERE contribution_id=ticket AND image=decode('YQ==','base64')) <> 1
        THEN RAISE EXCEPTION 'Missing or duplicated photo on retry'; END IF;
    IF editorial.review_contribution(ticket,gen_random_uuid(),'approve','ok',1,attempt) <> 'forbidden'
       OR editorial.review_contribution(ticket,actor,'approve','ok',2,attempt) <> 'conflict'
        THEN RAISE EXCEPTION 'Invalid review accepted'; END IF;
    FOR i IN 1..2 LOOP
        IF editorial.review_contribution(ticket,actor,'approve','ok',1,attempt) <> 'accepted'
            THEN RAISE EXCEPTION 'Review replay failed'; END IF;
    END LOOP;
    SELECT id INTO STRICT place FROM editorial.point_of_interest WHERE administrative_id=city AND name='Test market';
    IF (SELECT count(*) FROM editorial.poi_evidence WHERE poi_id=place AND reuse_decision='withheld') <> 3
        THEN RAISE EXCEPTION 'Expected three withheld facts'; END IF;
    proposal := proposal || jsonb_build_object('type','edit-poi','poiId',place,'baseRevision',1,'title','Renamed');
    ticket := gen_random_uuid();
    PERFORM editorial.save_staff_proposal(actor,ticket,repeat('d',64),repeat('e',64),repeat('f',64),proposal,'[]');
    PERFORM editorial.review_contribution(ticket,actor,'approve','ok',1,gen_random_uuid());
    IF NOT EXISTS (SELECT FROM editorial.point_of_interest WHERE id=place AND name='Renamed' AND revision=2)
        THEN RAISE EXCEPTION 'Correction lost identity'; END IF;
    ticket := gen_random_uuid();
    PERFORM editorial.save_staff_proposal(actor,ticket,repeat('1',64),repeat('2',64),repeat('3',64),proposal,'[]');
    BEGIN
        PERFORM editorial.review_contribution(ticket,actor,'approve','ok',1,gen_random_uuid());
        RAISE EXCEPTION 'Stale change accepted';
    EXCEPTION WHEN check_violation THEN NULL;
    END;
    ticket := gen_random_uuid();
    PERFORM editorial.save_staff_proposal(actor,ticket,repeat('4',64),repeat('5',64),repeat('6',64),
        proposal || '{"type":"new-poi"}','[]');
    BEGIN
        PERFORM editorial.review_contribution(ticket,actor,'approve','ok',1,gen_random_uuid());
        RAISE EXCEPTION 'Exact duplicate was applied';
    EXCEPTION WHEN unique_violation THEN NULL;
    END;
    PERFORM editorial.review_contribution(ticket,actor,'reject','Duplicate',1,gen_random_uuid());
    ticket := gen_random_uuid();
    PERFORM editorial.save_staff_proposal(actor,ticket,repeat('7',64),repeat('8',64),repeat('9',64),
        proposal || '{"type":"withdraw-poi","baseRevision":2}','[]');
    PERFORM editorial.review_contribution(ticket,actor,'approve','ok',1,gen_random_uuid());
    IF NOT EXISTS (SELECT FROM editorial.point_of_interest WHERE id=place AND withdrawn_at IS NOT NULL)
        OR (SELECT count(*) FROM editorial.poi_revision WHERE poi_id=place) <> 3
        THEN RAISE EXCEPTION 'Withdrawal lost history'; END IF;
    IF editorial.delete_poi_category(actor,'market') <> 'deleted' THEN
        RAISE EXCEPTION 'Withdrawn POI or stale drafts still block deletion';
    END IF;
    DECLARE
        writer uuid;
        pending uuid := gen_random_uuid();
        overwrite text;
        result text;
    BEGIN
        INSERT INTO editorial.staff_member(email,roles) VALUES('writer@example.test','{reviewer}') RETURNING id INTO writer;
        proposal := jsonb_build_object('type','correction','placeId',city,'title','Updated','description','Details','source','Test','baseRevision',1);
        SELECT outcome INTO result FROM editorial.submit_staff_locality(writer,pending,repeat('f1',32),repeat('12',32),repeat('13',32),proposal,'[]','');
        IF result IS DISTINCT FROM 'saved' OR editorial.review_contribution(pending,writer,'approve','',1,gen_random_uuid()) <> 'forbidden'
            THEN RAISE EXCEPTION 'Reviewer must wait for another reviewer'; END IF;
        SELECT outcome INTO result FROM editorial.submit_staff_locality(actor,gen_random_uuid(),repeat('14',32),repeat('15',32),repeat('16',32),proposal,'[]','');
        IF result <> 'conflict' THEN RAISE EXCEPTION 'Unconfirmed replacement'; END IF;
        SELECT outcome INTO result FROM editorial.submit_staff_locality(actor,gen_random_uuid(),repeat('14',32),repeat('15',32),repeat('16',32),proposal,'[]',pending::text||':1');
        IF result <> 'applied' OR NOT EXISTS (SELECT FROM editorial.administrative_unit WHERE id=city AND name='Updated' AND staff_description='Details')
            OR NOT EXISTS (SELECT FROM editorial.contribution WHERE id=pending AND status='superseded')
            THEN RAISE EXCEPTION 'Expected immediate locality correction'; END IF;
        proposal := jsonb_build_object('type','new-place','parentId',city,'placeKind','neighborhood','title','New area','description','Details','source','Test');
        SELECT outcome INTO result FROM editorial.submit_staff_locality(actor,gen_random_uuid(),repeat('17',32),repeat('18',32),repeat('19',32),proposal,'[]','');
        IF result <> 'applied' OR NOT EXISTS (SELECT FROM editorial.administrative_unit WHERE parent_id=city AND name='New area')
            THEN RAISE EXCEPTION 'Expected immediate locality creation'; END IF;
        pending := gen_random_uuid();
        proposal := jsonb_build_object('type','correction','placeId',city,'title','Reviewed','description','Second','source','Archive','baseRevision',2);
        SELECT outcome INTO result FROM editorial.submit_staff_locality(writer,pending,repeat('21',32),repeat('22',32),repeat('23',32),proposal,'[]','');
        IF result IS DISTINCT FROM 'saved' OR editorial.review_contribution(pending,actor,'reject','',1,gen_random_uuid()) <> 'invalid'
            THEN RAISE EXCEPTION 'Rejecting a locality requires a reason'; END IF;
        IF editorial.review_contribution(pending,actor,'approve','',1,gen_random_uuid()) <> 'accepted'
            THEN RAISE EXCEPTION 'A different reviewer can approve without a reason'; END IF;
        IF NOT EXISTS (SELECT FROM editorial.administrative_unit WHERE id=city AND name='Reviewed' AND staff_revision=3 AND staff_source='Archive')
            THEN RAISE EXCEPTION 'Review did not apply the locality change'; END IF;
        pending := gen_random_uuid();
        proposal := jsonb_build_object('type','new-poi','parentId',city,'title','Direct','category','local-test','source','Test');
        FOR i IN 1..2 LOOP
            SELECT outcome INTO result FROM editorial.submit_staff_poi(actor,gen_random_uuid(),repeat('a1',32),repeat('b1',32),
                repeat('c1',32),proposal,images,'');
            IF result <> 'applied' THEN RAISE EXCEPTION 'Expected immediate create and replay, got %',result; END IF;
        END LOOP;
        SELECT id INTO STRICT place FROM editorial.point_of_interest WHERE name='Direct';
        proposal := proposal || jsonb_build_object('type','edit-poi','poiId',place,'baseRevision',1,'description','First');
        SELECT outcome INTO result FROM editorial.submit_staff_poi(writer,pending,repeat('a2',32),repeat('b2',32),
            repeat('c2',32),proposal,'[]','');
        IF result <> 'saved' OR (SELECT revision FROM editorial.point_of_interest WHERE id=place) <> 1 THEN
            RAISE EXCEPTION 'Writer bypassed review'; END IF;
        IF editorial.review_contribution(pending,writer,'approve','',1,gen_random_uuid()) <> 'forbidden'
           OR editorial.review_contribution(pending,actor,'reject','',1,gen_random_uuid()) <> 'invalid' THEN
            RAISE EXCEPTION 'Invalid decision accepted'; END IF;
        overwrite := pending::text || ':1';
        proposal := proposal || '{"description":"Second"}';
        SELECT outcome INTO result FROM editorial.submit_staff_poi(actor,gen_random_uuid(),repeat('a3',32),repeat('b3',32),
            repeat('c3',32),proposal,'[]','');
        IF result <> 'conflict' THEN RAISE EXCEPTION 'Unconfirmed overwrite'; END IF;
        SELECT outcome INTO result FROM editorial.submit_staff_poi(actor,gen_random_uuid(),repeat('a3',32),repeat('b3',32),
            repeat('c3',32),proposal,images,overwrite);
        IF result <> 'applied' OR (SELECT status FROM editorial.contribution WHERE id=pending) <> 'superseded'
           OR (SELECT revision FROM editorial.point_of_interest WHERE id=place) <> 2 THEN RAISE EXCEPTION 'Replacement failed'; END IF;
        SELECT outcome INTO result FROM editorial.submit_staff_poi(actor,gen_random_uuid(),repeat('a4',32),repeat('b4',32),
            repeat('c4',32),proposal,'[]','');
        IF result <> 'conflict' THEN RAISE EXCEPTION 'Stale update'; END IF;
        SELECT outcome INTO result FROM editorial.submit_staff_poi(actor,gen_random_uuid(),repeat('a5',32),repeat('b5',32),
            repeat('c5',32),proposal || '{"type":"withdraw-poi","baseRevision":2}','[]','');
        IF result <> 'applied' THEN RAISE EXCEPTION 'Immediate withdrawal failed'; END IF;
        IF editorial.delete_poi_category(actor,'local-test') <> 'deleted' THEN RAISE EXCEPTION 'Category held'; END IF;
    END;
    IF EXISTS (SELECT FROM published.edition_pointer WHERE edition_id IS NOT NULL)
        THEN RAISE EXCEPTION 'Review published an edition'; END IF;
END $$;
ROLLBACK;

import { test } from 'node:test';
import assert from 'node:assert/strict';
import pg from 'pg';
import { readFile } from 'node:fs/promises';
import { postgresModeration } from '../apps/api/src/contributions/moderation-store.ts';
import { postgresPlaceDrafts } from '../apps/api/src/staff/place-drafts.ts';
import { postgresStaffCatalog } from '../apps/api/src/staff/catalog.ts';
import { randomUUID } from 'node:crypto';
import { importEditorialReference } from './seed-reference.mjs';
import { switchEdition } from './publish-edition.mjs';
import * as published from '../src/published.ts';

test('a disposable PostGIS pilot releases only a confirmed point and restores its edition', {
  skip: !process.env.POI_PILOT_TEST_URL,
}, async t => {
  const url = new URL(process.env.POI_PILOT_TEST_URL);
  assert.equal(url.hostname,'127.0.0.1');
  const root = new pg.Client({connectionString:url.href});
  await root.connect();
  const name = 'pilot_' + randomUUID().replaceAll('-','');
  await root.query('CREATE DATABASE ' + name + ' TEMPLATE template0');
  url.pathname = '/' + name;
  const db = new pg.Client({connectionString:url.href});
  t.after(async () => {
    await db.end();
    await root.query('DROP DATABASE ' + name);
    await root.end();
  });
  await db.connect();
  const read = path => readFile(new URL(path,import.meta.url),'utf8');
  await db.query('CREATE EXTENSION postgis');
  await db.query('GRANT CREATE ON DATABASE '+name+' TO places_migrator');
  await db.query('SET ROLE places_migrator');
  for (const [,file] of (await read('./migrate.sql')).matchAll(/\\ir (migrations\/\w+\.sql)/g))
    await db.query(await read(file));
  await importEditorialReference(db,JSON.parse(await read('../reference/congo.json')),JSON.parse(await read('../reference/identities.json')));
  const reviewer = randomUUID();
  await db.query("INSERT INTO editorial.staff_member(id,email,roles) VALUES ($1,'review@example.test','{reviewer}')",[reviewer]);
  const actor = randomUUID();
  await db.query("INSERT INTO editorial.staff_member(id,email,roles) VALUES ($1,'pilot@example.test','{reviewer}')",[actor]);
  const parentId='05d80510-ca0a-4fee-ae4f-44f17e3a8173';
  async function approve(change) {
    const ticket=randomUUID();
    const proposal={type:'new-poi',parentId,category:'market',title:'Test market',source:'private proof',...change};
    await db.query(`INSERT INTO editorial.contribution(id,request_digest,payload_digest,tracking_digest,expires_at,proposal,staff_author_id)
      VALUES ($1,repeat(md5($1::uuid::text),2),repeat('a',64),repeat('b',64),now(),$2,$3)`,[ticket,proposal,actor]);
    const result = await db.query("SELECT editorial.review_contribution($1,$2,'approve','',1,$3) AS decision",[ticket,reviewer,randomUUID()]);
    assert.equal(result.rows[0].decision,'accepted');
    await db.query("UPDATE editorial.poi_evidence SET reuse_decision='approved',public_credit='Test source' WHERE fact NOT IN ('position','address')");
  }
  const active = async () => JSON.parse((await db.query('SELECT payload FROM published.edition JOIN published.edition_pointer ON id=edition_id')).rows[0].payload);
  await approve({address:'12 rue Test', secondaryCategories:['hotel'],observationDate:'2025-02-03',
    location:{role:'entrance',latitude:-4.3,longitude:15.25}});
  const id=(await db.query('SELECT id FROM editorial.point_of_interest')).rows[0].id;
  const proof=(await db.query("SELECT source_ref, reuse_decision, observed_on::text FROM editorial.poi_evidence WHERE fact='position'")).rows[0];
  assert.equal(proof?.reuse_decision,'withheld');
  assert.equal(proof.observed_on,'2025-02-03');
  assert.equal((await db.query("SELECT count(*)::int AS n FROM editorial.geographic_observation WHERE id=$1 AND is_current",[proof.source_ref])).rows[0].n,1);
  await db.query('SET ROLE places_editor');
  const invalid=await postgresPlaceDrafts(db).save(actor,randomUUID(),{
    type:'new-poi',title:'Bad category',category:'market',source:'Test',parentId,secondaryCategories:['unknown-code']
  });
  assert.equal(invalid.status,'invalid');
  const listing=await postgresStaffCatalog(db).pois('market',1);
  assert.deepEqual(listing.items[0].location,{latitude:-4.3,longitude:15.25,role:'entrance'});
  assert.equal(listing.items[0].address,'12 rue Test');
  assert.deepEqual(listing.items[0].secondaryCategories,['hotel']);
  assert.equal(listing.items[0].revision,1);
  await db.query('SET ROLE places_migrator');
  await switchEdition(db,'publish','unlocated',null);
  assert.equal((await active()).pois[0].position,undefined);
  assert.equal((await active()).pois[0].address,undefined);
  await db.query("UPDATE editorial.poi_evidence SET reuse_decision='approved',public_credit='Survey' WHERE fact IN ('position','address')");
  await switchEdition(db,'publish','mapped','unlocated');
  const snapshot=await active();
  assert.deepEqual(snapshot.pois[0].position,{longitude:15.25,latitude:-4.3,role:'entrance',credit:'Survey'});
  assert.equal(snapshot.pois[0].address,'12 rue Test');
  assert.deepEqual(snapshot.pois[0].secondaryCategories,['hotel']);
  published.editionCatalog(snapshot);
  const layer=published.poiGeoJson(snapshot);
  assert.deepEqual(layer.features.map(f=>[f.id,f.geometry.coordinates]),[[id,[15.25,-4.3]]]);
  assert.doesNotMatch(JSON.stringify(layer),/private proof|provenance/);
  await approve({type:'edit-poi',poiId:id,baseRevision:1,title:'Test corrected',category:'hotel', location:{role:'centre',latitude:0,longitude:0}});
  await switchEdition(db,'publish','corrected','mapped');
  const corrected=await active();
  assert.deepEqual((await db.query('SELECT role FROM editorial.geographic_observation WHERE is_current AND poi_id=$1',[id])).rows,[{role:'centre'}]);
  assert.equal(corrected.pois[0].secondaryCategories,undefined);
  assert.equal(corrected.pois[0].id,id);
  assert.equal(corrected.pois[0].name,'Test corrected');
  assert.equal(published.poiGeoJson(corrected).features.length,0);
  await switchEdition(db,'rollback','mapped','corrected');
  assert.deepEqual(await active(),snapshot);
  const publisher=randomUUID();
  await db.query("INSERT INTO editorial.staff_member(id,email,roles) VALUES ($1,'publisher@example.test','{publisher}')",[publisher]);
  const drafts=postgresPlaceDrafts(db);
  const archive = (id, state) => postgresStaffCatalog(db).setArchived(publisher,id,state);
  const create = title => drafts.save(publisher,randomUUID(),{
    type:'new-place',placeKind:'neighborhood',parentId,title,description:'Internal',source:'Test'
  });

  await t.test('public proposals with a missing primary or secondary category stay pending',async () => {
    for (const codes of [{category:'missing'}, {category:'hotel',secondaryCategories:['missing']}]) {
      const ticket=randomUUID();
      const proposal={type:'new-poi',parentId,title:'Missing category',source:'Test',...codes};
      await db.query(`INSERT INTO editorial.contribution(id,request_digest,payload_digest,tracking_digest,expires_at,proposal)
        VALUES ($1,repeat(md5($1::uuid::text),2),repeat('a',64),repeat('b',64),now(),$2)`,[ticket,proposal]);
      assert.equal(await postgresModeration(db).decide(ticket,reviewer,{
        decision:'approve',reason:'',revision:1,requestId:randomUUID()
      }),'category-missing');
      const result=await db.query('SELECT status FROM editorial.contribution WHERE id=$1',[ticket]);
      assert.equal(result.rows[0].status,'pending');
    }
  });

  await t.test('active places prevent archival even on a leaf',async () => {
    await db.query('BEGIN');
    try {
      const area=await create('Test location');
      assert.equal(area.status,'applied');
      const hotel={type:'new-poi',parentId:area.id,title:'Active test hotel',category:'hotel',source:'Test'};
      assert.equal((await drafts.save(publisher,randomUUID(),hotel)).status,'applied');
      assert.equal((await drafts.save(publisher,randomUUID(),{...hotel,parentId:randomUUID()})).status,'invalid');
      assert.equal(await archive(area.id,true),'has-places');
    } finally {await db.query('ROLLBACK');}
  });

  await t.test('archived names can be reused, but restoring a duplicate fails',async () => {
    await db.query('BEGIN');
    try {
      const first=await create('Test quartier');
      assert.equal(await archive(first.id,true),'saved');
      const second=await create('Test quartier');
      assert.equal(second.status,'applied');
      assert.equal(await archive(first.id,false),'duplicate');
      assert.equal(await archive(second.id,true),'saved');
      assert.equal((await create('TÉST   Quartier')).status,'applied');
      assert.equal(await archive(first.id,false),'duplicate');
    } finally {await db.query('ROLLBACK');}
  });

  await t.test('a new locality and rename do not prevent publishing the approved baseline',async () => {
    const area=await create('Staff only');
    assert.equal(area.status,'applied');
    const rename=await drafts.save(publisher,randomUUID(),{type:'correction',placeId:parentId,
      title:'Unpublished rename',description:'Internal',source:'Test',baseRevision:1});
    assert.equal(rename.status,'applied');
    await switchEdition(db,'publish','independent','mapped');
    const next=await active();
    assert.equal(next.entities.some(row=>row.id===area.id),false);
    assert.equal(next.entities.find(row=>row.id===parentId).name,'Bacongo');
    assert.deepEqual(next.pois,corrected.pois);
    assert.equal((await postgresStaffCatalog(db).list('Unpublished rename','',1)).total,1);
  });

  await t.test('overlapping approval and replacement lock the POI before the draft',async () => {
    const edit={type:'edit-poi',poiId:id,parentId,baseRevision:2,title:'Concurrent',category:'hotel',source:'Test'};
    const pending=await drafts.save(actor,randomUUID(),edit);
    assert.equal(pending.status,'saved');
    const other=new pg.Client({connectionString:url.href});
    await other.connect();
    try {
      const pid=(await other.query('SELECT pg_backend_pid() AS pid')).rows[0].pid;
      await db.query('BEGIN');
      await db.query("SET LOCAL lock_timeout='800ms'");
      await db.query('SELECT FROM editorial.point_of_interest WHERE id=$1 FOR UPDATE',[id]);
      const decision=other.query("SELECT editorial.review_contribution($1,$2,'approve','',1,$3) AS status",
        [pending.id,reviewer,randomUUID()]).then(r=>r.rows[0].status,e=>e.code);
      let blocked=false;
      for(let i=0;i<100&&!blocked;i++){
        blocked=(await db.query('SELECT pg_backend_pid()=ANY(pg_blocking_pids($1)) AS blocked',[pid])).rows[0].blocked;
        if(!blocked) await new Promise(resolve=>setTimeout(resolve,20));
      }
      assert.ok(blocked);
      const result=await drafts.save(publisher,randomUUID(),{...edit,title:'Replacement'},[],pending.id+':1');
      assert.equal(result.status,'applied');
      await db.query('COMMIT');
      assert.equal(await decision,'conflict');
    } finally {await db.query('ROLLBACK');await other.end();}
  });
});

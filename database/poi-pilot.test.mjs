import { test } from 'node:test';
import assert from 'node:assert/strict';
import pg from 'pg';
import { readFile } from 'node:fs/promises';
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
});

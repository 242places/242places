import { test } from 'node:test';
import assert from 'node:assert/strict';
import pg from 'pg';
import { readFile } from 'node:fs/promises';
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
  const actor = randomUUID();
  await db.query("INSERT INTO editorial.staff_member(id,email,roles) VALUES ($1,'pilot@example.test','{reviewer}')",[actor]);
  const parentId='05d80510-ca0a-4fee-ae4f-44f17e3a8173';
  async function approve(change) {
    const ticket=randomUUID();
    const proposal={type:'new-poi',parentId,category:'market',title:'Test market',source:'private proof',...change};
    await db.query(`INSERT INTO editorial.contribution(id,request_digest,payload_digest,tracking_digest,expires_at,proposal,staff_author_id)
      VALUES ($1,repeat(md5($1::uuid::text),2),repeat('a',64),repeat('b',64),now(),$2,$3)`,[ticket,proposal,actor]);
    await db.query("SELECT editorial.review_contribution($1,$2,'approve','Test',1,$3)",[ticket,actor,randomUUID()]);
    await db.query("UPDATE editorial.poi_evidence SET reuse_decision='approved',public_credit='Test source' WHERE fact <> 'position'");
  }
  const active = async () => JSON.parse((await db.query('SELECT payload FROM published.edition JOIN published.edition_pointer ON id=edition_id')).rows[0].payload);
  await approve({});
  const id=(await db.query('SELECT id FROM editorial.point_of_interest')).rows[0].id;
  const observation=randomUUID();
  await db.query(`INSERT INTO editorial.geographic_observation(id,poi_id,role,revision,source_key,provenance,point,is_current)
    VALUES ($1,$2,'entrance',1,'test','{"private":"test"}',ST_SetSRID(ST_Point(15.25,-4.3),4326),true)`,[observation,id]);
  await switchEdition(db,'publish','unlocated',null);
  assert.equal((await active()).pois[0].position,undefined);
  await db.query(`INSERT INTO editorial.poi_evidence(poi_id,revision,fact,source_ref,reuse_decision,public_credit)
    VALUES ($1,1,'position',$2,'approved','Survey')`,[id,observation]);
  await switchEdition(db,'publish','mapped','unlocated');
  const snapshot=await active();
  assert.deepEqual(snapshot.pois[0].position,{longitude:15.25,latitude:-4.3,role:'entrance',credit:'Survey'});
  const layer=published.poiGeoJson(snapshot);
  assert.deepEqual(layer.features.map(f=>[f.id,f.geometry.coordinates]),[[id,[15.25,-4.3]]]);
  assert.doesNotMatch(JSON.stringify(layer),/private proof|provenance/);
  await approve({type:'edit-poi',poiId:id,baseRevision:1,title:'Test corrected'});
  await switchEdition(db,'publish','corrected','mapped');
  const corrected=await active();
  assert.equal(corrected.pois[0].id,id);
  assert.equal(corrected.pois[0].name,'Test corrected');
  assert.equal(published.poiGeoJson(corrected).features.length,0);
  await switchEdition(db,'rollback','mapped','corrected');
  assert.deepEqual(await active(),snapshot);
});

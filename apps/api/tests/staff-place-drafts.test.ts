import assert from 'node:assert/strict';
import sharp from 'sharp';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { loadCatalog } from '242places';
import { buildApp } from '../src/app.ts';
import { readStaffAccessConfig } from '../src/staff/config.ts';
import { OidcClient } from '../src/staff/oidc.ts';
import { postgresPlaceDrafts } from '../src/staff/place-drafts.ts';
import { PgStaffStore } from '../src/staff/store.ts';
import { digest, newToken } from '../src/staff/tokens.ts';
import { createEditorialDatabase, installLocalityWorkflow } from './support/database.ts';

test('a reviewer can file an attributed place draft without a public receipt', async t => {
  const db = await createEditorialDatabase();
  t.after(() => db.close());

  for (const migration of ['004_editorial_reference','012_catalogue_archiving']) {
    await db.exec(await readFile(new URL('../../../database/migrations/' + migration + '.sql', import.meta.url), 'utf8'));
  }
  const catalog = await loadCatalog();
  const parentId = catalog.resources.communes[0]!.id;
  await installLocalityWorkflow(db);
  for (const id of [parentId,'05d80510-ca0a-4fee-ae4f-44f17e3a8173']) {
    await db.query('INSERT INTO editorial.place_identity VALUES ($1)',[id]);
    if (id === parentId) await db.query("INSERT INTO editorial.administrative_unit(id,kind,name) VALUES ($1,'country','Test')",[id]);
    else await db.query("INSERT INTO editorial.administrative_unit(id,kind,name,parent_id,parent_kind) VALUES ($1,'department','Other',$2,'country')",[id,parentId]);
  }
  const config = readStaffAccessConfig({
    STAFF_OIDC_CLIENT_ID: 'synthetic-client',
    STAFF_OIDC_CLIENT_SECRET: 'synthetic-secret',
    STAFF_PUBLIC_ORIGIN: 'http://localhost:4396',
    EDITORIAL_DATABASE_URL: 'postgres://editor:test@127.0.0.1/places',
  })!;
  const store = new PgStaffStore(db);
  const reviewer = randomUUID();
  await db.query(
    "INSERT INTO editorial.staff_member (id,email,roles) VALUES ($1,'reviewer@example.test',ARRAY['reviewer'])",
    [reviewer],
  );
  const token = newToken();
  await store.openSession(reviewer, digest(token), 1800);
  await db.exec('SET ROLE places_editor');
  const drafts = postgresPlaceDrafts(db);
  const save = drafts.save;
  drafts.save = async (actor,key,input,photos) => {
    if (input.type !== 'new-poi') return save(actor,key,input,photos);
    assert.deepEqual(input.location,{latitude:-4.3,longitude:15.25,role:'entrance'});
    assert.equal(input.observationDate,'2025-02-03');
    assert.equal(photos?.length,1);
    assert.equal((await sharp(photos![0]!.variants[0]!.data).metadata()).format,'webp');
    return { status:'saved', id:randomUUID() };
  };
  const app = await buildApp({ catalog, staff: { config, store, oidc: new OidcClient(config), placeDrafts: drafts } });
  t.after(() => app.close());
  const cookie = '242staff_session=' + token;
  const session = await app.inject({ url: '/staff/session', headers: { cookie } });
  assert.equal(session.statusCode, 200);
  const submit = (body: object, headers = {
    cookie, origin: config.origin, 'x-242places-csrf': session.json().csrfToken as string,
  }) => app.inject({ url: '/staff/places/drafts', method: 'POST', headers, payload: body });
  const payload = { parentId, title: 'Quartier exemple', description: 'Une proposition documentée.', source: 'Archive locale, page 12', requestId: randomUUID() };
  const created = await submit(payload);
  assert.equal(created.statusCode, 201);
  assert.equal(created.headers['cache-control'], 'no-store');
  const response = created.json();
  assert.deepEqual(Object.keys(response), ['id']);
  assert.deepEqual((await submit(payload)).json(), response);
  const unauthenticated = await app.inject({ url: '/staff/places/drafts', method: 'POST', payload });
  assert.equal(unauthenticated.statusCode, 401);
  assert.equal((await submit({ ...payload, title: 'Un autre nom' })).statusCode, 409);
  assert.equal((await submit({ ...payload, parentId: randomUUID(), requestId: randomUUID() })).statusCode, 400);
  assert.equal((await submit({ ...payload, status: 'approved' })).statusCode, 400);
  assert.equal((await submit(payload, { cookie, origin: config.origin, 'x-242places-csrf': '' })).statusCode, 403);
  const { rows } = await db.query<{ proposal: { type: string; parentId: string }; status: string; author: string; revoked: boolean }>(
    'SELECT proposal,status,staff_author_id AS author,revoked_at IS NOT NULL AS revoked FROM editorial.contribution WHERE id=$1', [response.id]);
  assert.equal(rows[0]?.author, reviewer);
  assert.equal(rows[0]?.status, 'pending');
  assert.equal(rows[0]?.proposal.type, 'new-place');
  assert.equal(rows[0]?.proposal.parentId, parentId);
  assert.equal(rows[0]?.revoked, true);
  const jpeg = await sharp({ create: { width: 50, height: 40, channels: 3, background: 'white' } }).jpeg().toBuffer();
  const { parentId: _parent, ...correction } = payload;
  const withPhoto = { ...correction, placeId: parentId, requestId: randomUUID(),
    photos: [jpeg.toString('base64')], photoPermission: true };
  const poi = { ...payload, type:'new-poi', category:'hotel', location:{latitude:-4.3,longitude:15.25,role:'entrance'}, observationDate:'2025-02-03', photos:withPhoto.photos, photoPermission:true, requestId:randomUUID() };
  assert.equal((await submit({...poi, photoPermission:false})).statusCode,400);
  assert.equal((await submit({...poi, photos:Array(4).fill(poi.photos[0])})).statusCode,400);
  for (const location of [{latitude:0},{...poi.location,longitude:181},{...poi.location,role:'boundary'},{...poi.location,latitude:'0'}])
    assert.equal((await submit({...poi,location})).statusCode,400);
  assert.equal((await submit({...poi,secondaryCategories:['hotel']})).statusCode,400);
  assert.equal((await submit(poi)).statusCode,201);
  assert.equal((await submit({...poi,description:'',source:'',requestId:randomUUID()})).statusCode,201);
  assert.equal((await submit({...poi,source:'x'.repeat(501)})).statusCode,400);
  const corrected = await submit(withPhoto);
  assert.equal(corrected.statusCode, 201);
  assert.deepEqual((await submit(withPhoto)).json(), corrected.json());
  assert.equal((await submit({ ...withPhoto, photoPermission: false })).statusCode, 400);
  const media = await db.query<{ count: number }>(
    'SELECT count(*)::int AS count FROM editorial.contribution_photo WHERE contribution_id=$1', [corrected.json().id]);
  assert.equal(media.rows[0]?.count, 1);
  const photoEdit = { ...correction, placeId: '05d80510-ca0a-4fee-ae4f-44f17e3a8173', requestId: randomUUID(),
    removedPhotoIds: ['commons-88562381-1d3528f3f73b'] };
  assert.equal((await submit({ ...photoEdit, removedPhotoIds: ['city-dolisie'] })).statusCode, 400);
  assert.equal((await submit({ ...payload, removedPhotoIds: photoEdit.removedPhotoIds })).statusCode, 400);
  const withdrawal = await submit(photoEdit);
  assert.equal(withdrawal.statusCode, 201);
  assert.deepEqual((await submit(photoEdit)).json(), withdrawal.json());
  const savedWithdrawal = await db.query<{ state: string; ids: string[] }>(
    "SELECT status AS state, proposal->'removedPhotoIds' AS ids FROM editorial.contribution WHERE id=$1", [withdrawal.json().id]);
  assert.deepEqual(savedWithdrawal.rows[0], { state: 'pending', ids: photoEdit.removedPhotoIds });
  await assert.rejects(db.query("INSERT INTO editorial.contribution DEFAULT VALUES"), /permission denied/);
  await db.exec('RESET ROLE');
  await db.query("UPDATE editorial.staff_member SET roles='{publisher}' WHERE id=$1",[reviewer]);
  const direct = await submit({ ...payload, placeKind:'department', title:'Department', requestId:randomUUID() });
  assert.equal(direct.json().applied,true);
  const commune = await submit({...payload,parentId:direct.json().id,placeKind:'commune',requestId:randomUUID()});
  assert.equal(commune.statusCode,201);
  assert.equal((await submit({...poi,parentId:commune.json().id,requestId:randomUUID()})).statusCode,201);
  const duplicate = await submit({ ...payload, placeKind:'department', title:'  DÉPARTMeNT  ', requestId:randomUUID() });
  assert.equal(duplicate.statusCode,409);
  const edit = await submit({ ...correction, placeId:direct.json().id, baseRevision:1, requestId:randomUUID() });
  assert.equal(edit.json().applied,true);
  assert.equal((await submit({ ...correction, placeId:direct.json().id, baseRevision:1, requestId:randomUUID() })).statusCode,409);
  await db.query('UPDATE editorial.staff_member SET revoked_at = now() WHERE id=$1', [reviewer]);
  await db.exec('SET ROLE places_editor');
  const rejectedAfterRevocation = await drafts.save(reviewer, randomUUID(), {
    type: 'new-place', permission: true, parentId, title: payload.title, description: payload.description, source: payload.source,
  });
  assert.equal(rejectedAfterRevocation.status, 'forbidden');
});

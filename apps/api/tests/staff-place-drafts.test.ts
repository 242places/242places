import assert from 'node:assert/strict';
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
import { createEditorialDatabase } from './support/database.ts';

test('a reviewer can file an attributed place draft without a public receipt', async t => {
  const db = await createEditorialDatabase();
  t.after(() => db.close());
  await db.exec('CREATE ROLE places_intake NOLOGIN');
  for (const migration of ['006_contributions', '007_contribution_review', '011_staff_place_drafts']) {
    await db.exec(await readFile(new URL('../../../database/migrations/' + migration + '.sql', import.meta.url), 'utf8'));
  }
  const catalog = await loadCatalog();
  const parentId = catalog.resources.communes[0]!.id;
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
  await assert.rejects(db.query("INSERT INTO editorial.contribution DEFAULT VALUES"), /permission denied/);
  await db.exec('RESET ROLE');
  await db.query('UPDATE editorial.staff_member SET revoked_at = now() WHERE id=$1', [reviewer]);
  await db.exec('SET ROLE places_editor');
  const rejectedAfterRevocation = await drafts.save(reviewer, randomUUID(), {
    type: 'new-place', permission: true, parentId, title: payload.title, description: payload.description, source: payload.source,
  });
  assert.equal(rejectedAfterRevocation.status, 'forbidden');
});

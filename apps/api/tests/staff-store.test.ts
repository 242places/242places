import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { PGlite } from '@electric-sql/pglite';
import { PgStaffStore } from '../src/staff/store.ts';
import { digest, newToken } from '../src/staff/tokens.ts';
import { asAdministrator, createStoreDatabase } from './support/database.ts';

async function setup(t: { after(fn: () => unknown): void }) {
  const db = await createStoreDatabase();
  t.after(() => db.close());
  return { db, store: new PgStaffStore(db) };
}

async function addMember(db: PGlite, email: string, roles: string[]): Promise<string> {
  return asAdministrator(db, async () => (await db.query<{ id: string }>(
    'INSERT INTO editorial.staff_member (email, roles) VALUES ($1, $2::text[]) RETURNING id', [email, roles])).rows[0]!.id);
}

const attempt = () => ({ stateHash: digest(newToken()), bindingHash: digest(newToken()), nonce: newToken(), codeVerifier: newToken() });

test('a sign-in attempt is consumed once and only by the browser that started it', async t => {
  const { store } = await setup(t);
  const started = attempt();
  await store.startSignIn(started, 600);
  assert.equal(await store.takeSignIn(started.stateHash, digest(newToken())), undefined, 'another browser');
  assert.equal(await store.takeSignIn(digest(newToken()), started.bindingHash), undefined, 'an unknown state');
  assert.deepEqual(await store.takeSignIn(started.stateHash, started.bindingHash), { nonce: started.nonce, codeVerifier: started.codeVerifier });
  assert.equal(await store.takeSignIn(started.stateHash, started.bindingHash), undefined, 'a replay');
});

test('an expired attempt is refused and removed when the next sign-in starts', async t => {
  const { db, store } = await setup(t);
  const stale = attempt();
  await store.startSignIn(stale, 600);
  await asAdministrator(db, () => db.exec(`UPDATE editorial.staff_login_attempt
    SET created_at = now() - interval '20 minutes', expires_at = now() - interval '10 minutes'`));
  assert.equal(await store.takeSignIn(stale.stateHash, stale.bindingHash), undefined);
  assert.equal((await db.query('SELECT 1 FROM editorial.staff_login_attempt')).rows.length, 1, 'still stored until the next start');
  await store.startSignIn(attempt(), 600);
  assert.equal((await db.query('SELECT 1 FROM editorial.staff_login_attempt')).rows.length, 1, 'only the new attempt remains');
});

test('the allowlist lookup ignores case and padding and skips revoked members', async t => {
  const { db, store } = await setup(t);
  const id = await addMember(db, 'reviewer@example.test', ['reviewer']);
  await addMember(db, 'former@example.test', ['publisher']);
  await asAdministrator(db, () => db.exec("UPDATE editorial.staff_member SET revoked_at = now() WHERE email = 'former@example.test'"));
  assert.deepEqual(await store.findMemberByEmail('  Reviewer@Example.TEST '),
    { memberId: id, email: 'reviewer@example.test', roles: ['reviewer'], oidcSubject: null });
  assert.equal(await store.findMemberByEmail('former@example.test'), undefined);
  assert.equal(await store.findMemberByEmail('stranger@example.test'), undefined);
});

test('the provider subject is pinned at the first sign-in and never replaced or shared', async t => {
  const { db, store } = await setup(t);
  const first = await addMember(db, 'first@example.test', ['reviewer']);
  const second = await addMember(db, 'second@example.test', ['reviewer']);
  assert.equal(await store.bindSubject(first, 'subject-1'), true, 'pins');
  assert.equal(await store.bindSubject(first, 'subject-1'), true, 'the same account again');
  assert.equal(await store.bindSubject(first, 'subject-2'), false, 'a different account with the same e-mail');
  assert.equal(await store.bindSubject(second, 'subject-1'), false, 'a subject already owned by another member');
  assert.equal((await store.findMemberByEmail('first@example.test'))?.oidcSubject, 'subject-1');
  assert.equal((await store.findMemberByEmail('second@example.test'))?.oidcSubject, null);
  await asAdministrator(db, () => db.exec("UPDATE editorial.staff_member SET revoked_at = now() WHERE email = 'second@example.test'"));
  assert.equal(await store.bindSubject(second, 'subject-3'), false, 'a revoked member');
});

test('a session is found with the member current roles until it ends', async t => {
  const { db, store } = await setup(t);
  const id = await addMember(db, 'both@example.test', ['reviewer', 'publisher']);
  const token = newToken();
  const opened = await store.openSession(id, digest(token), 3600);
  const found = await store.findSession(digest(token));
  assert.equal(found?.sessionId, opened.sessionId);
  assert.deepEqual({ memberId: found?.memberId, email: found?.email, roles: found?.roles },
    { memberId: id, email: 'both@example.test', roles: ['reviewer', 'publisher'] });
  const remaining = found!.expiresAt.getTime() - Date.now();
  assert.ok(remaining > 3_500_000 && remaining <= 3_600_000, `about an hour, got ${remaining} ms`);
  assert.equal(await store.findSession(digest(newToken())), undefined);
  await store.endSession(digest(token));
  assert.equal(await store.findSession(digest(token)), undefined);
  await store.endSession(digest(token));
  await store.endSession(digest(newToken()));
});

test('an expired session is not found', async t => {
  const { db, store } = await setup(t);
  const token = newToken();
  await store.openSession(await addMember(db, 'late@example.test', ['reviewer']), digest(token), 3600);
  await asAdministrator(db, () => db.exec(`UPDATE editorial.staff_session
    SET created_at = now() - interval '2 hours', expires_at = now() - interval '1 second'`));
  assert.equal(await store.findSession(digest(token)), undefined);
});

test('a role change or a revoked member applies to the next lookup of an open session', async t => {
  const { db, store } = await setup(t);
  const id = await addMember(db, 'changing@example.test', ['publisher']);
  const token = newToken();
  await store.openSession(id, digest(token), 3600);
  assert.deepEqual((await store.findSession(digest(token)))?.roles, ['publisher']);
  await asAdministrator(db, () => db.exec("UPDATE editorial.staff_member SET roles = ARRAY['reviewer'] WHERE email = 'changing@example.test'"));
  assert.deepEqual((await store.findSession(digest(token)))?.roles, ['reviewer']);
  await asAdministrator(db, () => db.exec("UPDATE editorial.staff_member SET revoked_at = now() WHERE email = 'changing@example.test'"));
  assert.equal(await store.findSession(digest(token)), undefined);
});

test('the cookie value never reaches the database, only its digest', async t => {
  const { db, store } = await setup(t);
  const token = newToken();
  await store.openSession(await addMember(db, 'hidden@example.test', ['reviewer']), digest(token), 3600);
  const stored = (await db.query<{ row: string; hash: string }>(
    "SELECT row_to_json(s)::text AS row, encode(token_hash, 'hex') AS hash FROM editorial.staff_session s")).rows[0]!;
  assert.equal(stored.hash, digest(token).toString('hex'));
  assert.ok(!stored.row.includes(token), 'the raw token is absent from the stored row');
});

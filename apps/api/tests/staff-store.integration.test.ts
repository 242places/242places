import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import pg from 'pg';
import { PgStaffStore } from '../src/staff/store.ts';
import { digest, newToken } from '../src/staff/tokens.ts';

const url = process.env.DATABASE_URL;
const migration = (file: string) => readFileSync(new URL(`../../../database/migrations/${file}`, import.meta.url), 'utf8');

function databaseUrl(base: string, name: string): string {
  const target = new URL(base);
  target.pathname = `/${name}`;
  return target.toString();
}

/** A client that behaves like the application login: every statement runs as places_editor. */
async function applicationClient(connectionString: string): Promise<pg.Client> {
  const client = new pg.Client({ connectionString });
  await client.connect();
  await client.query('SET ROLE places_editor');
  return client;
}

test('the staff store applies the migrations and the application privileges on PostgreSQL',
  { skip: !url }, async t => {
    const name = `staff_test_${randomUUID().replaceAll('-', '')}`;
    const admin = new pg.Client({ connectionString: url });
    await admin.connect();
    const clients: pg.Client[] = [admin];
    t.after(async () => {
      await Promise.all(clients.slice(1).map(client => client.end()));
      await admin.query(`DROP DATABASE IF EXISTS ${name} WITH (FORCE)`);
      await admin.end();
    });
    // The group roles are cluster-wide. Create them the way database/bootstrap.sql does, then migrate as the migrator.
    await admin.query(`DO $$ DECLARE role_name text; BEGIN
      FOREACH role_name IN ARRAY ARRAY['places_migrator', 'places_editor', 'places_reader'] LOOP
        IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = role_name) THEN EXECUTE format('CREATE ROLE %I NOLOGIN', role_name); END IF;
      END LOOP; END $$`);
    await admin.query(`CREATE DATABASE ${name} TEMPLATE template0`);
    const owner = new pg.Client({ connectionString: databaseUrl(url!, name) });
    await owner.connect();
    clients.push(owner);
    await owner.query('GRANT places_migrator TO CURRENT_USER');
    await owner.query(`GRANT CREATE ON DATABASE ${name} TO places_migrator`);
    await owner.query(`BEGIN; SET LOCAL ROLE places_migrator; ${migration('001_roles_and_schemas.sql')} ${migration('002_staff_access.sql')} ${migration('003_staff_actions.sql')} COMMIT`);

    const first = await applicationClient(databaseUrl(url!, name));
    const second = await applicationClient(databaseUrl(url!, name));
    clients.push(first, second);
    const store = new PgStaffStore(first);
    const concurrent = new PgStaffStore(second);
    const addMember = async (email: string, roles: string[]) => (await owner.query<{ id: string }>(
      'INSERT INTO editorial.staff_member (email, roles) VALUES ($1, $2::text[]) RETURNING id', [email, roles])).rows[0]!.id;

    await t.test('the application login cannot add a member or change an identity', async () => {
      for (const statement of [
        "INSERT INTO editorial.staff_member (email, roles) VALUES ('intruder@example.test', ARRAY['publisher'])",
        "UPDATE editorial.staff_member SET roles = ARRAY['publisher']",
        'DELETE FROM editorial.staff_member',
        'DELETE FROM editorial.staff_session',
        "UPDATE editorial.staff_login_attempt SET nonce = 'other'",
        "UPDATE editorial.staff_action SET action = 'review'",
        'DELETE FROM editorial.staff_action',
      ]) await assert.rejects(first.query(statement), { code: '42501' }, statement);
    });

    await t.test('the application appends editorial actions but cannot rewrite them', async () => {
      const member = await addMember('auditor@example.test', ['publisher']);
      const record = await store.recordAction(member, 'publish', 'communes', '00000000-0000-4000-8000-000000000001');
      assert.equal(record.action, 'publish');
      assert.equal(record.resource, 'communes');
      const purged = await first.query('SELECT editorial.purge_staff_sessions() AS purged');
      assert.equal(typeof purged.rows[0]?.purged, 'number');
    });

    await t.test('a sign-in attempt can be consumed by exactly one of two concurrent callbacks', async () => {
      const attempt = { stateHash: digest(newToken()), bindingHash: digest(newToken()), nonce: newToken(), codeVerifier: newToken() };
      await store.startSignIn(attempt, 600);
      const results = await Promise.all(Array.from({ length: 6 }, (_, index) =>
        (index % 2 ? concurrent : store).takeSignIn(attempt.stateHash, attempt.bindingHash)));
      assert.equal(results.filter(Boolean).length, 1);
      assert.deepEqual(results.find(Boolean), { nonce: attempt.nonce, codeVerifier: attempt.codeVerifier });
    });

    await t.test('subjects are pinned once and a duplicate subject is refused by the database', async () => {
      const reviewer = await addMember('reviewer@example.test', ['reviewer']);
      const publisher = await addMember('publisher@example.test', ['publisher']);
      assert.equal(await store.bindSubject(reviewer, 'subject-1'), true);
      assert.equal(await store.bindSubject(reviewer, 'subject-2'), false);
      assert.equal(await store.bindSubject(publisher, 'subject-1'), false);
      assert.equal((await store.findMemberByEmail('Publisher@Example.test'))?.oidcSubject, null);
    });

    await t.test('revocation and role changes apply to the next lookup, on any connection', async () => {
      const member = await addMember('session@example.test', ['reviewer']);
      const token = newToken();
      await store.openSession(member, digest(token), 3600);
      assert.deepEqual((await concurrent.findSession(digest(token)))?.roles, ['reviewer']);
      await owner.query("UPDATE editorial.staff_member SET roles = ARRAY['publisher'] WHERE email = 'session@example.test'");
      assert.deepEqual((await concurrent.findSession(digest(token)))?.roles, ['publisher']);
      await store.endSession(digest(token));
      assert.equal(await concurrent.findSession(digest(token)), undefined);
      const second = newToken();
      await store.openSession(member, digest(second), 3600);
      await owner.query("UPDATE editorial.staff_member SET revoked_at = now() WHERE email = 'session@example.test'");
      assert.equal(await concurrent.findSession(digest(second)), undefined);
    });
  });

import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { createEditorialDatabase, asRole } from './support/database.ts';
import { PgStaffStore } from '../src/staff/store.ts';

const migration = new URL('../../../database/migrations/010_staff_access_management.sql', import.meta.url);
const token = createHash('sha256').update('authorized fixture').digest();

test('an access administrator has a dedicated session role', async (t) => {
  const db = await createEditorialDatabase();
  t.after(() => db.close());
  await db.exec(readFileSync(migration, 'utf8'));
  const { rows: [admin] } = await db.query<{ id: string }>(
    "INSERT INTO editorial.staff_member (email, roles) VALUES ('admin@example.test', ARRAY['access-admin']) RETURNING id",
  );
  await asRole(db, 'places_editor', async () => {
    const store = new PgStaffStore(db);
    await store.openSession(admin!.id, token, 3600);
    assert.deepEqual((await store.findSession(token))?.roles, ['access-admin']);
  });
});


test('an administrator manages only reviewer and publisher access, with revocation and audit', async (t) => {
  const { postgresStaffAccess } = await import('../src/staff/access-management.ts');
  const db = await createEditorialDatabase();
  t.after(() => db.close());
  await db.exec(readFileSync(migration, 'utf8'));
  const { rows: [admin] } = await db.query<{ id: string }>(
    "INSERT INTO editorial.staff_member (email, roles) VALUES ('admin@example.test', ARRAY['access-admin']) RETURNING id",
  );
  const actor = admin!.id;
  const manager = postgresStaffAccess(db);
  let reviewer = '';
  await asRole(db, 'places_editor', async () => {
    assert.equal(await manager.grant(actor, 'reviewer@example.test', ['reviewer']), 'accepted');
    const members = await manager.list(actor);
    assert.deepEqual(members.map(({ email }) => email), ['admin@example.test', 'reviewer@example.test']);
    reviewer = members[1]!.id;
    assert.equal(await manager.grant(reviewer, 'someone@example.test', ['publisher']), 'forbidden');
    assert.deepEqual(await manager.list(reviewer), []);
    assert.equal(await manager.setRevoked(actor, actor, true), 'protected');
    assert.equal(await manager.grant(actor, 'admin@example.test', ['reviewer']), 'protected');
    assert.equal(await manager.setRevoked(actor, '40796335-46f1-4c48-b2a1-b394daaee448', true), 'not-found');

    const store = new PgStaffStore(db);
    assert.equal(await store.bindSubject(reviewer, 'verified-provider-subject'), true);
    await store.openSession(reviewer, token, 3600);
    assert.equal(await manager.grant(actor, 'reviewer@example.test', ['reviewer']), 'accepted');
    assert.ok(await store.findSession(token), 'a repeated grant leaves sessions intact');

    assert.equal(await manager.setRevoked(actor, reviewer, true), 'accepted');
    assert.equal(await store.findMemberByEmail('reviewer@example.test'), undefined);
    assert.equal(await store.findSession(token), undefined);
    const revokedMember = (await manager.list(actor)).find(({ id }) => id === reviewer);
    assert.ok(revokedMember?.revokedAt);

    assert.equal(await manager.setRevoked(actor, reviewer, false), 'accepted');
    assert.equal((await store.findMemberByEmail('reviewer@example.test'))?.oidcSubject, 'verified-provider-subject');
    assert.equal(await store.findSession(token), undefined, 'restoration cannot reactivate a revoked session');

    await assert.rejects(db.query(
      "UPDATE editorial.staff_member SET roles = ARRAY['access-admin'] WHERE id = $1", [reviewer],
    ), /permission denied/);
    await assert.rejects(db.query('DELETE FROM editorial.staff_access_audit'), /permission denied/);
  });

  const audit = await db.query<{ actor_id: string; revoked: boolean; previous_revoked: boolean | null }>(
    'SELECT actor_id, revoked, previous_revoked FROM editorial.staff_access_audit WHERE member_id = $1', [reviewer],
  );
  assert.equal(audit.rows.length, 3);
  assert.ok(audit.rows.every(({ actor_id }) => actor_id === actor));
  assert.deepEqual(audit.rows.map(({ revoked, previous_revoked }) => `${previous_revoked}:${revoked}`).sort(),
    ['false:true', 'null:false', 'true:false']);
});


test('allowlist routes require a live administrator session, same origin, and CSRF for writes', async (t) => {
  const { buildApp } = await import('../src/app.ts');
  const { postgresStaffAccess } = await import('../src/staff/access-management.ts');
  const { readStaffAccessConfig } = await import('../src/staff/config.ts');
  const { OidcClient } = await import('../src/staff/oidc.ts');
  const { digest, newToken } = await import('../src/staff/tokens.ts');

  const db = await createEditorialDatabase();
  t.after(() => db.close());
  await db.exec(readFileSync(migration, 'utf8'));
  const { rows: [admin, reviewer] } = await db.query<{ id: string }>(
    `INSERT INTO editorial.staff_member (email, roles)
     VALUES ('admin@example.test', ARRAY['access-admin']), ('reviewer@example.test', ARRAY['reviewer'])
     RETURNING id`,
  );
  const config = readStaffAccessConfig({
    STAFF_OIDC_CLIENT_ID: 'fixture',
    STAFF_OIDC_CLIENT_SECRET: 'fixture-only',
    STAFF_PUBLIC_ORIGIN: 'http://localhost:3000',
    EDITORIAL_DATABASE_URL: 'postgres://fixture:fixture@127.0.0.1/fixture',
  })!;
  await asRole(db, 'places_editor', async () => {
    const store = new PgStaffStore(db);
    const adminToken = newToken();
    const reviewerToken = newToken();
    await store.openSession(admin!.id, digest(adminToken), 3600);
    await store.openSession(reviewer!.id, digest(reviewerToken), 3600);
    const app = await buildApp({ staff: {
      config, store, oidc: new OidcClient(config), accessManagement: postgresStaffAccess(db),
    } });
    try {
      const cookie = '242staff_session=' + adminToken;
      const csrf = (await app.inject({ url: '/staff/session', headers: { cookie } })).json().csrfToken as string;
      const read = await app.inject({ url: '/staff/access', headers: { cookie } });
      assert.equal(read.statusCode, 200);
      assert.equal(read.headers['cache-control'], 'no-store');
      assert.equal(read.json().members.length, 2);
      assert.equal((await app.inject('/staff/access')).statusCode, 401);
      assert.equal((await app.inject({
        url: '/staff/access', headers: { cookie: '242staff_session=' + reviewerToken },
      })).statusCode, 403);

      const post = (headers: Record<string, string>, roles: string[] = ['reviewer']) => app.inject({
        method: 'POST', url: '/staff/access', headers: { cookie, ...headers },
        payload: { email: '  NEW@Example.Test ', roles },
      });
      const authorized = { origin: config.origin, 'x-242places-csrf': csrf };
      assert.equal((await post({ origin: config.origin })).statusCode, 403);
      assert.equal((await post({ ...authorized, origin: 'https://untrusted.example' })).statusCode, 403);
      assert.equal((await post(authorized, ['access-admin'])).statusCode, 400);
      assert.equal((await post(authorized)).statusCode, 204);

      const added = (await app.inject({ url: '/staff/access', headers: { cookie } })).json().members
        .find((member: { email: string }) => member.email === 'new@example.test');
      assert.ok(added);
      const revoke = await app.inject({
        method: 'PATCH', url: '/staff/access/' + added.id,
        headers: { cookie, ...authorized }, payload: { revoked: true },
      });
      assert.equal(revoke.statusCode, 204);
      assert.equal(await store.findMemberByEmail('new@example.test'), undefined);
    } finally {
      await app.close();
    }
  });
});

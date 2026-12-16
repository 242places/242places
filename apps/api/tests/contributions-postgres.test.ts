import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { PGlite } from '@electric-sql/pglite';
import { postgresContributions, type ContributionRecord } from '../src/contributions/store.ts';

const migration = new URL('../../../database/migrations/006_contributions.sql', import.meta.url);

test('intake SQL can create and retrieve receipts, but cannot read evidence or edit a decision', async t => {
  const database = new PGlite();
  t.after(() => database.close());
  await database.exec('CREATE SCHEMA editorial; CREATE ROLE places_intake NOLOGIN;');
  await database.exec(await readFile(migration, 'utf8'));
  await database.exec('SET ROLE places_intake');
  const store = postgresContributions(database);
  const record: ContributionRecord = {
    id: randomUUID(), requestDigest: 'a'.repeat(64), payloadDigest: 'b'.repeat(64),
    trackingDigest: 'c'.repeat(64), expiresAt: new Date('2027-03-01T00:00:00Z'),
    input: { type: 'correction', title: 'Proposed label', description: 'Synthetic description',
      source: 'Synthetic evidence', permission: true, placeId: randomUUID() },
  };
  const saves = await Promise.all([store.save(record), store.save({ ...record, id: randomUUID() })]);
  assert.equal(saves[0].id, saves[1].id);
  const id = saves[0].id;
  const now = new Date('2027-01-01T00:00:00Z');
  assert.equal(await store.status(id, record.trackingDigest, now), 'pending');
  assert.equal(await store.status(id, 'd'.repeat(64), now), undefined);
  assert.equal(await store.status(id, record.trackingDigest, record.expiresAt), undefined);
  await assert.rejects(database.query('SELECT proposal FROM editorial.contribution'), /permission denied/);
  await assert.rejects(database.query("UPDATE editorial.contribution SET status = 'approved'"), /permission denied/);
  await database.exec('RESET ROLE');
  await database.query('UPDATE editorial.contribution SET revoked_at = now() WHERE id = $1', [id]);
  await database.exec('SET ROLE places_intake');
  assert.equal(await store.status(id, record.trackingDigest, now), undefined);
});

import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { PGlite } from '@electric-sql/pglite';

async function migration(database, file) {
  await database.exec(await readFile(new URL(`./migrations/${file}`, import.meta.url), 'utf8'));
}

test('editorial decisions preserve history, reject stale revisions, and allow safe retries', async t => {
  const database = new PGlite();
  t.after(() => database.close());
  await database.exec('CREATE ROLE places_editor; CREATE ROLE places_reader; CREATE ROLE places_intake;');
  await migration(database, '001_roles_and_schemas.sql');
  await migration(database, '002_staff_access.sql');
  await migration(database, '006_contributions.sql');
  await migration(database, '007_contribution_review.sql');
  const reviewer = randomUUID();
  const outsider = randomUUID();
  const proposal = randomUUID();
  await database.query('INSERT INTO editorial.staff_member (id,email,roles,revoked_at) VALUES ($1,$2,$3,NULL),($4,$5,$3,now())',
    [reviewer, 'editor@example.test', ['reviewer'], outsider, 'revoked@example.test']);
  await database.query(`INSERT INTO editorial.contribution
    (id,request_digest,payload_digest,tracking_digest,expires_at,proposal)
    VALUES ($1,$2,$3,$4,now()+interval '1 day','{}')`, [proposal, 'a'.repeat(64), 'b'.repeat(64), 'c'.repeat(64)]);
  await database.exec('SET ROLE places_editor');
  const decide = async (actor, decision, revision, key, reason = 'Checked source') =>
    (await database.query('SELECT editorial.review_contribution($1,$2,$3,$4,$5,$6) AS result',
      [proposal, actor, decision, reason, revision, key])).rows[0].result;
  const key = randomUUID();
  assert.equal(await decide(outsider, 'approve', 1, key), 'forbidden');
  assert.equal(await decide(reviewer, 'request-changes', 1, key), 'accepted');
  assert.equal(await decide(reviewer, 'request-changes', 1, key), 'accepted');
  assert.equal(await decide(reviewer, 'reject', 1, key), 'conflict');
  assert.equal(await decide(reviewer, 'reject', 1, randomUUID()), 'conflict');
  assert.equal(await decide(reviewer, 'approve', 2, randomUUID()), 'accepted');
  const history = (await database.query('SELECT decision FROM editorial.contribution_decision WHERE contribution_id=$1 ORDER BY base_revision', [proposal])).rows;
  assert.deepEqual(history, [{ decision: 'request-changes' }, { decision: 'approve' }]);
  assert.equal(await decide(reviewer, 'reject', 3, randomUUID()), 'conflict');
  await assert.rejects(database.exec('DELETE FROM editorial.contribution_decision'), /permission denied/);
  await assert.rejects(database.exec("UPDATE editorial.contribution SET status='published'"), /permission denied/);
});

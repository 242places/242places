import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import sharp from 'sharp';
import { createEditorialDatabase } from './support/database.ts';
import { processContributionPhotos } from '../src/contributions/photos.ts';

test('catalogue sync includes only local approved WebP variants, once per path', async () => {
  const { approvedPaths } = await import('../src/contributions/r2.ts');
  assert.deepEqual(approvedPaths([
    {reviewStatus:'approved',src:'/images/a.webp',srcSet:'/images/a.webp 384w, /images/b.webp 768w'},
    {reviewStatus:'pending',src:'/images/private.webp'},
    {reviewStatus:'approved',src:'/images/../secrets.webp'},
  ]),['/images/a.webp','/images/b.webp']);
});

test('only approved variants transfer once across intake, catalogue and POI proposals, including retries', async t => {
  const db = await createEditorialDatabase();
  t.after(() => db.close());
  await db.exec('CREATE ROLE places_intake NOLOGIN');
  const migrate = async (name: string) => db.exec(await readFile(new URL('../../../database/migrations/' + name + '.sql', import.meta.url),'utf8'));
  for (const name of ['006_contributions','007_contribution_review','009_contribution_photos','011_staff_place_drafts']) await migrate(name);
  const actor = randomUUID();
  await db.query("INSERT INTO editorial.staff_member(id,email,roles) VALUES ($1,'test@example.test',ARRAY['reviewer'])",[actor]);
  const [photo] = await processContributionPhotos([await sharp({create:{width:900,height:450,channels:3,background:'red'}}).png().toBuffer()]);
  async function proposal(type: string, staff = false) {
    const id = randomUUID();
    const hash = id.replaceAll('-','').repeat(2);
    await db.query(`INSERT INTO editorial.contribution(id,request_digest,payload_digest,tracking_digest,expires_at,proposal,staff_author_id)
      VALUES ($1,$2,$2,$2,now(),$3,$4)`,[id,hash,{type},staff ? actor : null]);
    for (const v of photo!.variants) await db.query(`INSERT INTO editorial.contribution_photo
      (contribution_id,slot,size,width,height,digest,image) VALUES ($1,1,$2,$3,$4,$5,$6)`,[id,v.size,v.width,v.height,photo!.digest,v.data]);
    return id;
  }
  async function review(id: string, action = 'approve', revision = 1) {
    assert.equal((await db.query("SELECT editorial.review_contribution($1,$2,$3,'checked',$4,$5) AS result",
      [id,actor,action,revision,randomUUID()])).rows[0]?.result,'accepted');
  }
  await review(await proposal('correction'));
  await migrate('019_photo_transfers');
  await migrate('024_transfer_failures');
  const { transferNext, r2Config } = await import('../src/contributions/r2.ts');
  assert.equal(r2Config({}),undefined);
  assert.throws(() => r2Config({R2_BUCKET:'private'}));
  await proposal('new-place');
  await review(await proposal('new-place'),'reject');
  const removed = await proposal('new-poi');
  await db.query('SELECT editorial.set_contribution_photo_removed($1,$2,1::smallint,true,1)',[removed,actor]);
  await review(removed,'approve',2);
  await review(await proposal('new-poi',true));
  await review(await proposal('new-place',true));
  await db.exec('SET ROLE places_editor');
  const uploaded: string[] = [];
  const put = async (key: string, image: Uint8Array) => {
    assert.match(key,/^approved\/[a-f0-9]{64}\.webp$/);
    assert.equal((await sharp(image).metadata()).format,'webp');
    uploaded.push(key);
  };
  let failed = '';
  await assert.rejects(transferNext(db,async key => { failed=key; throw new Error('offline'); }),/offline/);
  for (let i=0;i<8;i++) assert.equal(await transferNext(db,put),true);
  assert.equal(await transferNext(db,put),false);
  await db.exec("RESET ROLE; UPDATE editorial.photo_transfer SET available_at=now() WHERE uploaded_at IS NULL; SET ROLE places_editor");
  assert.equal(await transferNext(db,put),true);
  assert.equal(uploaded.at(-1),failed);
  assert.equal(new Set(uploaded).size,3);
  await db.exec("RESET ROLE; UPDATE editorial.photo_transfer SET uploaded_at=NULL,object_key=NULL,attempts=7,available_at=now() WHERE attempts=2; SET ROLE places_editor");
  await assert.rejects(transferNext(db, async () => { throw Object.assign(new Error('private detail'), {code:'ETIMEDOUT'}); }));
  await db.exec("RESET ROLE; UPDATE editorial.photo_transfer SET available_at=now() WHERE uploaded_at IS NULL; SET ROLE places_editor");
  assert.equal(await transferNext(db, put), false);
  assert.deepEqual((await db.query('SELECT attempts,last_error FROM editorial.photo_transfer WHERE failed_at IS NOT NULL')).rows,
    [{attempts:8,last_error:'ETIMEDOUT'}]);
  assert.equal(await transferNext(db,put),false);
});

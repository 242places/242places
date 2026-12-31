import assert from 'node:assert/strict';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { buildApp } from '../src/app.ts';
import type { ContributionRecord, ContributionStore } from '../src/contributions/store.ts';

const placeId = 'be83c679-2667-4935-9dad-0f63456298ad';
const proposal = {
  type: 'correction', placeId, title: 'Recorded name',
  description: 'Correct transcription in the gazette.',
  source: 'Gazette, p. 12', permission: true,
};
const submitUrl = '/v1/contributions';
const statusUrl = '/v1/contributions/status';

test('POI intake accepts a commune without coordinates and rejects client decisions', async t => {
  const { store, records } = setupStore();
  const app = await buildApp({ contributions: { store, receiptSecret: 'test-secret-for-receipts' } });
  t.after(() => app.close());
  const payload = { type: 'new-poi', parentId: placeId, title: 'Test market', category: 'market',
    source: 'Test register', permission: true, description: 'Independent observation' };
  const send = (extra: object) => app.inject({ method: 'POST', url: submitUrl,
    headers: { 'idempotency-key': randomUUID() }, payload: { ...payload, ...extra } });
  assert.equal((await send({})).statusCode, 201);
  assert.deepEqual([...records.values()][0]!.input, payload);
  assert.equal((await send({category:'hotel'})).statusCode,201);
  const details = {address:'12 rue Test',secondaryCategories:['hotel'],location:{latitude:0,longitude:15.25,role:'centre'}};
  assert.equal((await send(details)).statusCode,201);
  assert.deepEqual([...records.values()].at(-1)!.input,{...payload,...details});
  assert.equal((await send({location:{latitude:91,longitude:0,role:'centre'}})).statusCode,400);
  for (const bad of [{category:'other'}, {type:'new-place'}, {reuseDecision:'approved'},
    {parentId:'17f0f4ef-2dfc-4001-8ec0-b86921de6675'}]) assert.equal((await send(bad)).statusCode, 400);
});

function setupStore() {
  const records = new Map<string, ContributionRecord>();
  const store: ContributionStore = {
    async save(record) {
      const existing = records.get(record.requestDigest);
      if (existing) return existing;
      records.set(record.requestDigest, record);
      return record;
    },
    async status(id, digest, now) {
      const record = [...records.values()].find(record => record.id === id &&
        record.trackingDigest === digest && record.expiresAt > now);
      return record ? { status: 'pending', ...(record.uploads?.length && { photoStatus: 'processing' }) } : undefined;
    },
  };
  return { store, records };
}

test('submission is idempotent and returns only the same private receipt on retry', async t => {
  const { store, records } = setupStore();
  const app = await buildApp({ contributions: { store, receiptSecret: 'test-secret-for-receipts' } });
  t.after(() => app.close());
  const headers = { 'idempotency-key': randomUUID() };
  const first = await app.inject({ method: 'POST', url: submitUrl, headers, payload: proposal });
  assert.equal(first.statusCode, 201);
  assert.equal(first.headers['cache-control'], 'no-store');
  const receipt = first.json();
  assert.deepEqual(Object.keys(receipt).sort(), ['id', 'trackingToken']);
  assert.match(receipt.trackingToken, /^[A-Za-z0-9_-]{43}$/);
  const stored = [...records.values()][0]!;
  assert.equal(stored.trackingDigest, createHash('sha256').update(receipt.trackingToken).digest('hex'));
  assert.doesNotMatch(JSON.stringify(stored), new RegExp(receipt.trackingToken));
  const retry = await app.inject({ method: 'POST', url: submitUrl, headers, payload: proposal });
  assert.equal(retry.statusCode, 201);
  assert.deepEqual(retry.json(), receipt);
  assert.equal(records.size, 1);
  const changed = await app.inject({ method: 'POST', url: submitUrl, headers,
    payload: { ...proposal, description: 'A different proposal.' } });
  assert.equal(changed.statusCode, 409);
});

test('status requires the receipt for that proposal, remains private and expires', async t => {
  const { store, records } = setupStore();
  let now = new Date('2026-12-01T00:00:00.000Z');
  const app = await buildApp({ contributions: { store, receiptSecret: 'test-secret-for-receipts', now: () => now } });
  t.after(() => app.close());
  const submit = async () => (await app.inject({ method: 'POST', url: submitUrl,
    headers: { 'idempotency-key': randomUUID() }, payload: proposal })).json();
  const first = await submit();
  const second = await submit();
  assert.equal(records.size, 2);
  const read = (payload: Record<string, string>) => app.inject({ method: 'POST', url: statusUrl, payload });
  const valid = await read(first);
  assert.equal(valid.statusCode, 200);
  assert.deepEqual(valid.json(), { status: 'pending' });
  assert.equal(valid.headers['cache-control'], 'no-store');
  assert.equal(valid.headers.etag, undefined);
  for (const invalid of [
    { id: first.id, trackingToken: second.trackingToken },
    { id: placeId, trackingToken: first.trackingToken },
  ]) assert.equal((await read(invalid)).statusCode, 404);
  now = new Date('2027-04-01T00:00:00.000Z');
  assert.equal((await read(first)).statusCode, 404);
});

test('submission rejects fabricated workflow state, missing consent and unrelated places', async t => {
  const { store, records } = setupStore();
  const app = await buildApp({ contributions: { store, receiptSecret: 'test-secret-for-receipts' } });
  t.after(() => app.close());
  for (const payload of [
    { ...proposal, status: 'approved' },
    { ...proposal, permission: false },
    { ...proposal, permission: 'true' },
    { ...proposal, source: '' },
    { ...proposal, observationDate: '2026-02-30' },
    { ...proposal, placeId: randomUUID() },
    { ...proposal, type: 'new-place' },
    { ...proposal, parentId: placeId },
  ]) {
    const response = await app.inject({ method: 'POST', url: submitUrl,
      headers: { 'idempotency-key': randomUUID() }, payload });
    assert.equal(response.statusCode, 400, JSON.stringify(payload));
  }
  const missingKey = await app.inject({ method: 'POST', url: submitUrl, payload: proposal, remoteAddress: '127.0.0.2' });
  assert.equal(missingKey.statusCode, 400);
  assert.equal(records.size, 0);
});

test('contribution service disabled without a configured store', async t => {
  const app = await buildApp();
  t.after(() => app.close());
  assert.equal((await app.inject({ method: 'POST', url: submitUrl, payload: proposal })).statusCode, 404);
  assert.equal((await app.inject('/v1/communes?limit=1')).statusCode, 200);
});

test('a phone-size photo can be submitted without geographic correction fields', async t => {
  const { store, records } = setupStore();
  const app = await buildApp({ contributions: { store, receiptSecret: 'test-secret-for-receipts' } });
  t.after(() => app.close());
  const { default: sharp } = await import('sharp');
  const upload = await sharp(randomBytes(2700 * 1000 * 3), { raw: { width: 2700, height: 1000, channels: 3 } }).png().toBuffer();
  assert.ok(upload.length > 6 * 1024 * 1024);
  const payload = { type: 'photos', placeId, permission: true, photoPermission: true, photos: [upload.toString('base64')] };
  const response = await app.inject({ method: 'POST', url: submitUrl,
    headers: { 'idempotency-key': randomUUID() }, payload });
  assert.equal(response.statusCode, 201, response.body);
  assert.equal([...records.values()][0]?.input.type, 'photos');
  assert.equal([...records.values()][0]?.uploads?.[0]?.length, upload.length);
  const status = await app.inject({ method: 'POST', url: statusUrl, payload: response.json() });
  assert.deepEqual(status.json(), { status: 'pending', photoStatus: 'processing' });
  const missing = await app.inject({ method: 'POST', url: submitUrl,
    headers: { 'idempotency-key': randomUUID() }, payload: { type: 'photos', placeId, permission: true } });
  assert.equal(missing.statusCode, 400);
  const oversized = await app.inject({ method: 'POST', url: submitUrl,
    headers: { 'idempotency-key': randomUUID() },
    payload: { ...payload, photos: [Buffer.alloc(13 * 1024 * 1024).toString('base64')] } });
  assert.equal(oversized.statusCode, 413);
  assert.equal(oversized.json().error.code, 'CONTRIBUTION_PHOTO_TOO_LARGE');
  assert.equal(records.size, 1);
});

test('photos are accepted atomically with a submitted proposal and stay out of its receipt', async t => {
  const { store, records } = setupStore();
  const app = await buildApp({ contributions: { store, receiptSecret: 'test-secret-for-receipts' } });
  t.after(() => app.close());
  const { default: sharp } = await import('sharp');
  const photo = await sharp({ create: { width: 900, height: 600, channels: 3, background: 'orange' } }).jpeg().toBuffer();
  const headers = { 'idempotency-key': randomUUID() };
  const payload = { ...proposal, photoPermission: true, photos: [photo.toString('base64')] };
  const response = await app.inject({ method: 'POST', url: submitUrl, headers, payload });
  assert.equal(response.statusCode, 201);
  assert.deepEqual(Object.keys(response.json()).sort(), ['id', 'trackingToken']);
  const stored = [...records.values()][0]!;
  assert.ok(!('photos' in stored.input));
  assert.deepEqual(stored.uploads, [photo]);
  const retry = await app.inject({ method: 'POST', url: submitUrl, headers, payload });
  assert.deepEqual(retry.json(), response.json());
  const withoutPermission = await app.inject({ method: 'POST', url: submitUrl, headers,
    payload: { ...payload, photoPermission: false } });
  assert.equal(withoutPermission.statusCode, 400);
  const changed = await app.inject({ method: 'POST', url: submitUrl, headers,
    payload: { ...payload, photos: [Buffer.from('not an image').toString('base64')] } });
  assert.equal(changed.statusCode, 400);
  assert.equal(records.size, 1);
});

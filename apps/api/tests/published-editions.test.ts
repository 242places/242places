import assert from 'node:assert/strict';
import { test } from 'node:test';
import { editionCatalog, editionDigest, loadCongoReference, type PublishedEdition } from '242places';
import { buildApp } from '../src/app.ts';
import type { PublishedSnapshot } from '../src/published.ts';

test('public reads, downloads and conditional caching follow the active revision and rollback', async t => {
  const reference = await loadCongoReference();
  const country = reference.entities.find(entity => entity.kind === 'country')!;
  const eligible = reference.entities.find(entity => entity.kind === 'department')!;
  const sources = reference.metadata.sources.filter(source => !source.license.includes('NOASSERTION'));
  const make = (id: string, includeDepartment: boolean): PublishedSnapshot => {
    const entities = includeDepartment ? [country,eligible] : [country];
    const edition: PublishedEdition = { metadata: { contractVersion:'1.0', datasetVersion:id, sources },
      entities, coverage:{ status:'partial', completeGeographicInventory:false, reviewedAt:null,
        sourceDates:[], referenceCounts: includeDepartment ? {country:1,department:1} : {country:1} } };
    const payload = JSON.stringify(edition);
    return { id, payload, sha256:editionDigest(payload), catalog:editionCatalog(edition) };
  };
  const a = make('edition-a',true), b = make('edition-b',false);
  let active: PublishedSnapshot | undefined = a;
  const app = await buildApp({ rateLimitMax: 5, editionSource: {
    async current() { if (!active) throw new Error(); return active; },
    async get(id) { return [a,b].find(snapshot => snapshot.id === id); },
  } });
  t.after(() => app.close());
  const departmentList = '/v1/departments';
  const first = await app.inject(departmentList);
  assert.equal(first.json().meta.datasetVersion, a.id);
  assert.equal(first.json().data[0].id, eligible.id);
  assert.match(first.headers['cache-control']!, /max-age=0/);
  for (let index = 0; index < 6; index++) {
    const edition = await app.inject('/v1/edition');
    assert.equal(edition.statusCode, 200);
    assert.equal(edition.body, a.payload);
  }
  const editionHead = await app.inject({ method: 'HEAD', url: '/v1/edition' });
  assert.equal(editionHead.statusCode, 200);
  assert.equal(editionHead.headers['x-content-sha256'], a.sha256);
  assert.equal(editionHead.body, '');
  const unchanged = await app.inject({ url: departmentList, headers: { 'if-none-match': first.headers.etag! } });
  assert.equal(unchanged.statusCode,304);
  active=b;
  const changed = await app.inject({ url: departmentList, headers: { 'if-none-match': first.headers.etag! } });
  assert.equal(changed.statusCode,200);
  assert.equal(changed.json().meta.datasetVersion,b.id);
  assert.deepEqual(changed.json().data,[]);
  const live = await app.inject('/v1/edition');
  assert.equal(live.body,b.payload);
  assert.equal(live.headers['cache-control'],'no-store');
  assert.equal(live.headers.etag,undefined);
  const old = await app.inject('/v1/editions/edition-a');
  assert.equal(old.body,a.payload);
  assert.match(old.headers['cache-control']!,/immutable/);
  active=a;
  const head = await app.inject({method:'HEAD',url:departmentList});
  assert.equal(head.headers['x-242places-edition'], a.id);
  assert.equal(head.headers.etag,first.headers.etag);
  assert.equal((await app.inject(departmentList)).statusCode,429);
  active=undefined;
  assert.equal((await app.inject({ url: '/v1/dataset', remoteAddress: '192.0.2.1' })).statusCode,503);
});

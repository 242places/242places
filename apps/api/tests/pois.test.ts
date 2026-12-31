import {test} from 'node:test';
import assert from 'node:assert/strict';
import { loadCatalog, editionCatalog, editionDigest, loadCongoReference, type PublishedEdition } from '242places';
import { buildApp } from '../src/app.ts';

test('published POIs respect ancestry, categories, pagination and legacy rollback', async t => {
  const reference = await loadCongoReference();
  const city = 'be83c679-2667-4935-9dad-0f63456298ad';
  const district = '05d80510-ca0a-4fee-ae4f-44f17e3a8173';
  const other = '46071a86-1951-4fcd-805b-456070a39791';
  const poi = { id:'11111111-1111-4111-8111-111111111111', name:'Marché test', category:'market',
    address:'12 rue Test',secondaryCategories:['hotel'],administrativeId:district, revision:1, credits:['Fixture'] };
  const make = (live:boolean) => {
    const id = live ? 'pilot' : 'previous';
    const entities = reference.entities.filter(e => [city,district,other,'bf82f843-df29-444b-ba2d-fc9df50f220f',reference.entities.find(e=>e.kind==='country')!.id].includes(e.id));
    const edition: PublishedEdition = {metadata:{...reference.metadata,datasetVersion:id,
      sources:reference.metadata.sources.filter(s=>!s.license.includes('NOASSERTION'))}, entities,
      coverage:{status:'partial',completeGeographicInventory:false,reviewedAt:null,sourceDates:[],
        referenceCounts:{country:1,department:1,commune:2,arrondissement:1},...(live ? {poiCount:1}:{})},
      ...(live ? {pois:[poi],poiCategories:[{code:'market',fr:'Marché',en:'Market'},{code:'hotel',fr:'Hôtel',en:'Hotel'}]} : {})};
    const payload = JSON.stringify(edition);
    return {id,payload,sha256:editionDigest(payload),catalog:editionCatalog(edition)};
  };
  let active = make(true);
  const app = await buildApp({contributions:{receiptSecret:'synthetic-test-receipt-key',
    store:{async save(record){return record;},async status(){return undefined;}}},catalog:await loadCatalog(),editionSource:{async current(){return active},async get(){return active}}});
  t.after(()=>app.close());
  const list = '/v1/pois?administrativeId=';
  const result = {...poi, locality:{name:'Bacongo',resource:'arrondissements'}, categoryLabel:{fr:'Marché',en:'Market'}};
  const first = await app.inject(list+city+'&scope=descendants&q=marche&category=market');
  assert.equal(first.statusCode,200);
  assert.deepEqual(first.json().data,[result]);
  assert.deepEqual((await app.inject(list+city+'&category=hotel')).json().data,[result]);
  assert.deepEqual((await app.inject(list+city+'&scope=direct')).json().data,[]);
  assert.deepEqual((await app.inject(list+district+'&scope=direct')).json().data,[result]);
  assert.deepEqual((await app.inject(list+other)).json().data,[]);
  assert.deepEqual((await app.inject(list+city+'&category=clinic')).json().data,[]);
  assert.deepEqual((await app.inject('/v1/pois?offset=1')).json().data,[]);
  assert.equal((await app.inject('/v1/pois?limit=101')).statusCode,400);
  assert.equal((await app.inject('/v1/poi-categories')).json().data[0].fr,'Marché');
  assert.deepEqual((await app.inject('/v1/pois/'+poi.id)).json().data,result);
  for (const q of ['HOTEL','hôtel','market']) {
    assert.deepEqual((await app.inject(list+city+'&q='+encodeURIComponent(q))).json().data,[result]);
    assert.deepEqual((await app.inject(list+other+'&q='+encodeURIComponent(q))).json().data,[]);
  }
  assert.equal((await app.inject('/v1/search?q=Marche%20test')).json().meta.total,0);
  const example = (await app.inject('/docs/fr/pois/get/openapi.json')).json();
  assert.deepEqual(example.paths['/v1/pois/{id}'].get.responses[200].content['application/json'].example.data,result);
  active=make(false);
  const legacy = (await app.inject('/v1/poi-categories')).json().data;
  assert.ok(legacy.some((item:{code:string})=>item.code==='hotel'));
  const submission = await app.inject({method:'POST',url:'/v1/contributions',
    headers:{'idempotency-key':crypto.randomUUID()},payload:{type:'new-poi',parentId:district,
      title:'Example',category:'hotel',source:'Example',permission:true,description:'Example'}});
  assert.equal(submission.statusCode,201);
  const empty = (await app.inject(list+city)).json();
  assert.deepEqual(empty.data,[]);
  assert.equal(empty.meta.datasetVersion,'previous');
  assert.equal((await app.inject('/v1/pois/'+poi.id)).statusCode,404);
});

test('API guides and OpenAPI distinguish administrative localities from places', async t => {
  const app = await buildApp();
  t.after(()=>app.close());
  const paths = (await app.inject('/openapi.json')).json().paths;
  assert.match(paths['/v1/search'].get.summary,/localities/i);
  assert.match(paths['/v1/places/{id}'].get.summary,/locality/i);
  for (const language of ['fr','en']) {
    const guide = await app.inject('/docs/'+language+'/model');
    assert.match(guide.body,/\/v1\/search\?q=Brazzaville/);
    assert.match(guide.body,/\/v1\/pois\?administrativeId=/);
    const spec = (await app.inject('/docs/'+language+'/pois/list/openapi.json')).json();
    const params = Object.fromEntries(spec.paths['/v1/pois'].get.parameters.map((p:{name:string;description:string})=>[p.name,p.description]));
    assert.match(params.scope,/direct/);
    assert.match(params.category,/second/i);
    assert.match(params.administrativeId,/localit/i);
    assert.match(params.q,/cat.g/i);
  }
});

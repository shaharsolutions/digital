// node --experimental-test-module-mocks --test tests/siteops-resilience.mjs
// In-process HTTP responses and stores only. Test imports a new worker per scenario.
import {test, mock} from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
const hash = text => createHash('sha256').update(text).digest('hex');
const doc = paths => {
  const paused=paths.map(hash).sort();
  return {version:hash(paused.join(',')),paused};
};
const blocked=doc(['/customer','/tools/reports']);
const enabled=doc([]);
let state=blocked, unavailable=false, invalid=false, originCalls=0, worker=0;
let record,etag=0,failing=false,writes=0,beforeWrite;
const cache=new Map();
const token='SITEOPS_BLOB_STORE_ID';
for(const key of [token,'SITEOPS_BLOB_READ_WRITE_TOKEN','BLOB_STORE_ID','BLOB_READ_WRITE_TOKEN']) delete process.env[key];
const eventKey=Symbol.for('@vercel/request-context');
globalThis[eventKey]={get:()=>({cache})};
globalThis.fetch=async(url,options)=>{
  originCalls++;
  assert.equal(url,'https://server.shaharsolutions.com/_siteops/v1');
  assert.equal(options.headers,undefined);
  assert.equal(options.redirect,'error');
  if (unavailable) throw Error('offline');
  if (invalid) return Response.json(invalid);
  return Response.json(state);
};
const objectStore={
  async get(path,opts) {
    assert.equal(path,'siteops/shaharsolutions.com/policy-v2.json');
    assert.equal(opts.access,'private');
    assert.equal(opts.useCache,false);
    if(failing) throw Error('storage error');
    if(!record) return null;
    return {statusCode:200,blob:{etag:String(etag),size:record.length},stream:new Response(record).body};
  },
  async put(path,body,opts) {
    assert.equal(opts.access,'private');
    if(failing) throw Error('storage error');
    if(beforeWrite) {const cb=beforeWrite;beforeWrite=undefined;await cb();}
    if (record && opts.ifMatch!==String(etag)) throw Error('ETag conflict');
    if (!record) assert.equal(opts.allowOverwrite,false);
    record=body;etag++;writes++;
  }
};
mock.module('@vercel/blob',{namedExports:objectStore});
async function boot(){
  const {default:guard}=await import('../middleware.ts?instance='+worker++);
  return async (path,status=200,method='GET')=>{
    const r=await guard(new Request('https://shaharsolutions.com'+path,{method,headers:{Cookie:'private'}}));
    assert.equal(r.status,status,method+' '+path+' got '+r.status);
    if(status===503){
      assert.equal(r.headers.get('X-SiteOps-Status'),'paused');
      assert.match(r.headers.get('Cache-Control'),/no-store/);
    } else if (!path.startsWith('/siteops-link-check') && status!==204) {
      assert.equal(r.headers.get('x-middleware-next'),'1');
    }
    return r;
  };
}
const check=async (gate,snapshot,expected)=>{
  const res=await gate('/siteops-link-check');
  assert.deepEqual(await res.json(),{service:'siteops-v1',version:snapshot?.version??null});
  if(expected)assert.equal(res.headers.get('x-siteops-replica'),expected);
};
const probe=async(gate,source,snapshot)=>{
  const initial=originCalls;
  const out=await (await gate('/siteops-link-check?mode=recovery')).json();
  assert.equal(out.source,source);
  if(snapshot)assert.equal(out.version,snapshot.version);
  assert.equal(originCalls,initial);
};
const exercise=async gate=>{
  for (const path of ['/customer','/customer/','/customer/a?b=12','/CUSTOMER/inner','/%63ustomer','/tools/reports/1','/customer%2fa']) {
    for(const method of ['GET','POST','HEAD'])await gate(path,503,method);
  }
  for(const path of ['/','/control','/control/api/session','/api/x','/tools','/tools/reports-2','/customer-two','/active'])await gate(path);
  await gate('/siteops-smoke/check',204);
};
test('cold recovery with the regional replica and no store',async()=>{
  const gate=await boot();
  await check(gate,blocked,'cache');
  unavailable=true;
  const cold=await boot();
  await probe(cold,'cache',blocked);
  await exercise(cold);
  await check(cold,null,'cache');
  unavailable=false;state=enabled;
  await check(gate,enabled,'cache');
  unavailable=true;
  await (await boot())('/customer');
  await check(cold,null);
  await cold('/customer');
});
test('when both remote layers are missing, recover the release copy only for paused routes',async()=>{
  cache.clear(); unavailable=true;
  const gate=await boot();
  await probe(gate,'release');
  await gate('/active');
  await gate('/siteops-smoke/independent',204);
  await check(gate,null,'release');
});
test('durable persistence across cold workers, cache eviction and unpause',async()=>{
  process.env[token]='store_test';unavailable=false;state=blocked;
  const g=await boot();
  await check(g,blocked,'blob');
  await check(g,blocked,'blob');
  assert.equal(writes,1);
  unavailable=true;cache.clear();
  await probe(g,'blob',blocked);
  await exercise(await boot());
  await exercise(g);
  await check(g,null,'blob');
  unavailable=false;state=enabled;
  await check(await boot(),enabled,'blob');
  assert.equal(writes,2);
  unavailable=true;cache.clear();
  await probe(g,'blob',enabled);
  await (await boot())('/customer');
  await check(g,null);
  await g('/customer');
});
test('invalid primary never replaces the last verified state',async()=>{
  state=blocked;unavailable=false;const gate=await boot();
  await check(gate,blocked,'blob');
  const initial=writes;
  for (const candidate of [{},{version:'bad',paused:[]},{...blocked,paused:[]},{...blocked,paused:[123]}]) {
    invalid=candidate;
    await check(gate,null,'blob');
    await exercise(gate);
  }
  invalid=false;
  assert.equal(writes,initial);
  failing=true;unavailable=true;
  await probe(gate,'cache',blocked);
  await exercise(await boot());
  cache.clear();await check(gate,null,'unconfirmed');
  await exercise(gate);
  failing=false;unavailable=false;
});
test('older write cannot roll back a newer verified policy',async()=>{
  const later=doc(['/active']);
  beforeWrite=async()=>{record=JSON.stringify({...later,observed:Date.now()});etag++;};
  state=enabled;
  await check(await boot(),null,'unconfirmed');
  unavailable=true;cache.clear();
  const fresh=await boot();
  await probe(fresh,'blob',later);
  await fresh('/customer');
  await fresh('/active',503);
});

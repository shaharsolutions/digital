const {test} = require('node:test');
const assert = require('node:assert/strict');
const {createZamirHandler} = require('../api/zamir-intake');
const origin = 'https://shaharsolutions.com';
const guestKey = 'a'.repeat(64);

function site(key) {
  const calls = [];
  const handler = createZamirHandler({guestKey:key, relayUrl:'https://script.google.com/macros/s/test/exec',
    request: async (_, init) => {
      const input = JSON.parse(init.body);
      calls.push(input);
      return {ok:true, json:async () => input.session === 'expired' ? {status:401} :
        {status:200, data:input.action === 'page' ? {locked:false,items:[]} : {ok:true}}};
    }});
  async function run(cookie = '', method = 'GET', from = origin) {
    const res = {headers:{}, setHeader(k,v){ this.headers[k]=v;return this; }, status(n){ this.code=n;return this; },
      send(value){ this.content=value; }, json(value){ this.content=value; }};
    await handler({method,headers:{host:new URL(origin).host,origin:from,cookie},
      body:{method:'resumeZamirStaff',args:[]}},res);
    return res;
  }
  return {run,calls};
}

test('Temporary mode supports fresh and expired browsers, then closes without accepting guest cookies', async()=>{
  const {run,calls} = site(guestKey);
  const page = await run();
  assert.match(page.content, /"guest":true/);
  assert.ok(!page.content.includes(guestKey));
  const cookie = page.headers['Set-Cookie'][0].split(';')[0];
  assert.equal((await run(cookie,'POST')).code,200);
  assert.equal(calls[0].guest, calls[1].guest);
  assert.equal((await run(cookie,'POST','https://example.test')).code,403);
  assert.equal((await run('','POST')).code,401);
  await run();
  assert.notEqual(calls[2].guest,calls[0].guest);
  assert.match((await run('__Host-zamir-session=expired')).content, /"guest":true/);
  assert.match((await run('__Host-zamir-session=active')).content, /"guest":false/);
  assert.equal(calls.at(-1).guestKey,undefined);
  const closed = site('');
  assert.match((await closed.run(cookie)).content,/google-sign-in/);
  assert.equal((await closed.run(cookie,'POST')).code,401);
  assert.equal(closed.calls.length,0);
});

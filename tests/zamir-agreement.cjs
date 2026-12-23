'use strict';
const assert = require('node:assert/strict');
const chrome = require('puppeteer-core');
const {createZamirHandler} = require('../api/zamir-intake');
const {signingError} = require('../api/_lib/zamir-signature');
const site = 'https://shaharsolutions.com';
const dog = 'כלב בדיקה';
const owner = 'בעלים לדוגמה';
const signer = 'חותם בדיקה';
const save = 'saveZamirStaffRecord';
const config = {
  protocol: 2, trial: true, canEditDeclaration: true, maxPhotoBytes: 10485760,
  attachmentTypes: {vaccine: {title:'חיסונים', pdf:true}, dog: {title:'תמונת הכלב'}},
  vaccineLimit: 8, inlineUploadChars: 90000,
  signing: {title: 'הצהרה לבדיקה', terms:'נוסח מדומה לצורך בדיקה', acceptance:'קראתי ואישרתי', version:'1'},
  items: [
    ['header','פרטי הבעלים'],
    ['text','שם מלא של הבעלים',true,'',null,'question-14'],
    ['section','פרטי הכלב'],
    ['text','שם האורח/ת',true,'',null,'question-1'],
    ['attachment','תמונת הכלב',false,'',null,'dog'],
    ['section','חיסונים ווטרינר'],
    ['attachment','מסמכי חיסונים',true,'',null,'vaccine']
  ]
};

async function check(browser, mobile) {
  // No external services or live records. The real HTTP handler runs against a memory relay.
  const page = await browser.newPage();
  await page.setViewport(mobile ? {width:390,height:844,isMobile:true,hasTouch:true} : {width:1350,height:900});
  const errors = [];
  page.on('pageerror', e=>{errors.push(e.message);console.log(e.message)});
  let accepted, uploaded, edits=0, searches=0, changed, calls=0, pdfRequested=false, filed=false;
  const mode={fastIntake:mobile, signedUploadChars:90000, renderFromSnapshot:true};
  const handler = createZamirHandler({request: async (url, init) => {
    const {action,method,args} = JSON.parse(init.body);
    calls++;
    let data;
    if(action==='page') data={...config,...mode};
    if(action==='guest-page') data={...config,publicForm:true,publicToken:'test',requestId:'guest'};
    if(method===save){
      const [record,files]=args;
      if(record.fastAction==='pdf'){
        assert.equal(record.requestId,accepted.requestId);
        assert.equal(record.snapshot.signature.name,signer);
        assert.equal(record.snapshot.signature.png,accepted.signature.png);
        assert.equal(signingError(record.snapshot.signature),null);
        pdfRequested=true;
      } else if(record.fastAction==='file'){
        assert.ok(pdfRequested);
        filed=true;
      } else if(record.id) {
        edits++;
        assert.equal(record.revision, 'revision-1');
        assert.equal(record.signature, undefined);
        assert.equal(files.vaccine[0].id,'vaccine-test');
        assert.equal(files.dog[0].id,'dog-test');
      } else {
        accepted=record;
        uploaded=files;
      }
      data={ok:true,id:'test-1',timestamp:'23/12/2026',
        filingPending:record.fastAction==='accept',queued:record.fastAction==='accept'};
    }
    if(method==='getZamirStaffRecord') data={
      id:'test-1',revision:'revision-1',timestamp:'23/12/2026',values:accepted,
      details:[{title:'שם מלא של החותם',value:accepted.signature.name}],
      attachments:Object.fromEntries(['vaccine','dog'].map(k=>[k,[{id:k+'-test',name:uploaded[k][0].name,unavailable:true}]]))
    };
    if(method==='searchZamirStaffRecords'){
      searches++;
      data={total:1,results:[{owner,dog,id:'test-1'}]};
    }
    if(method==='saveZamirDeclaration'){
      changed=args[0]; data={ok:true,signing:{...config.signing,terms:changed,version:'2'}};
    }
    return {ok:true,json:async()=>({status:200,data})};
  }});
  const run = async (method,body,staff=true) => {
    const res = {headers:{},setHeader(k,v){this.headers[k]=v;return this},status(s){this.code=s;return this},
      json(data){this.data=data;this.body=JSON.stringify(data);return this},send(s){this.body=s;return this}};
    await handler({method,body,headers:{origin:site,host:'shaharsolutions.com',cookie:staff?'__Host-zamir-session=fixture':''}},res);
    return res;
  };
  for(const method of ['getZamirStaffRecord','searchZamirStaffRecords','saveZamirDeclaration']){
    for(const staff of [false,true]) assert.equal((await run('POST',{method,publicToken:'test',args:['test']},staff)).code,401);
  }
  assert.equal(calls,0);
  let staff=false;
  await page.setRequestInterception(true);
  page.on('request',async req=>{
    if(req.url().startsWith('blob:')||req.url().startsWith('data:'))return req.continue();
    if(![site+'/zamirdogs',site+'/api/zamir-intake'].includes(req.url()))return req.abort();
    const res=await run(req.method(), req.postData(),staff);
    return req.respond({status:res.code,contentType:req.method()==='GET'?'text/html; charset=utf-8':'application/json',body:res.body});
  });
  const visible=sel=>page.$eval(sel,e=>!!e.getClientRects().length);
  const value=sel=>page.$eval(sel,e=>e.value);
  const text=sel=>page.$eval(sel,e=>e.textContent.trim());
  const click=sel=>page.click(sel);
  const submit=()=>click('#submit-intake');
  const opened=sel=>page.waitForSelector(sel,{visible:true,timeout:5500});
  await page.goto(site+'/zamirdogs',{waitUntil:'domcontentloaded'});
  for(const current of [false,true]){
    staff=current;
    if(staff)await page.reload({waitUntil:'domcontentloaded'});
    assert.equal(await text('h1'),'הסכם קבלת אורחים');
    assert.equal(await text('#staff-fields section:first-child h2'),'פרטי הכלב');
    assert.equal(await text('#section-links a:first-child'),'פרטי הכלב');
    assert.equal(await visible('#search-button'),staff);
    assert.equal(await visible('#edit-declaration'),staff);
    assert.equal(await visible('#staff-login'),!staff);
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
    await submit();
    assert.ok((await text('#signer-name-error')).includes('שם פרטי'));
    assert.ok((await text('#signature-pad-error')).includes('לחתום'));
    assert.equal(accepted,undefined);
    if(!staff)continue;
    await page.type('#question-1',dog);
    await page.type('#question-14',owner);
    await page.evaluate(()=>{
      for(const k of ['vaccine','dog']){
        const file=document.getElementById(k+'-upload');
        const dt=new DataTransfer();
        const data=atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a9FYAAAAASUVORK5CYII=');
        dt.items.add(new File([Uint8Array.from(data,c=>c.charCodeAt(0))],k+'.png',{type:'image/png'}));
        file.files=dt.files;
        file.dispatchEvent(new Event('change',{bubbles:true}));
      }
    });
    await click('#accept-terms');
    await page.type('#signer-name','חותם');
    await click('#signature-pad');
    await submit();
    assert.ok(await text('#signer-name-error'));
    assert.ok(await text('#signature-pad-error'));
    assert.equal(accepted,undefined);
    await page.type('#signer-name',' בדיקה');
    await submit();
    assert.equal(await text('#signer-name-error'),'');
    assert.ok(await text('#signature-pad-error'));
    const sign=async()=>{
      await page.$eval('#signature-pad',e=>e.scrollIntoView({block:'center'}));
      const pad=await page.$('#signature-pad');
      const {x,y}=await pad.boundingBox();
      if(mobile){
        await page.touchscreen.touchStart(x+42,y+45);
        await page.touchscreen.touchMove(x+96,y+94);
        await page.touchscreen.touchMove(x+173,y+33);
        await page.touchscreen.touchEnd();
      }else{
        await page.mouse.move(x+42,y+45);await page.mouse.down();
        await page.mouse.move(x+96,y+94,{steps:6}); await page.mouse.move(x+173,y+33,{steps:9});await page.mouse.up();
      }
    };
    await sign();
    await page.$eval('#signer-name',e=>{e.value='  ';e.dispatchEvent(new Event('input',{bubbles:true}))});
    await submit();
    assert.ok(await text('#signer-name-error'));
    assert.equal(await text('#signature-pad-error'),'');
    assert.equal(accepted,undefined);
    await page.$eval('#signer-name',e=>{e.value=''});
    await page.type('#signer-name',signer);
    await click('#clear-signature');
    await submit();
    assert.ok(await text('#signature-pad-error'));
    assert.equal(accepted,undefined);
    const blanks=await page.evaluate(()=>{
      const c=document.createElement('canvas');c.width=720;c.height=220;
      const ctx=c.getContext('2d'), png=()=>c.toDataURL().split(',')[1], clear=png();
      ctx.fillStyle='white';ctx.fillRect(0,0,c.width,c.height);const white=png();
      ctx.fillStyle='black';ctx.fillRect(350,80,4,4);const tap=png();
      ctx.fillRect(0,0,c.width,c.height);return [clear,white,tap,png()];
    });
    const before=calls;
    for(const png of [...blanks,'','bad data']){
      for(const fastAction of [undefined,'accept']){
        const r=await run('POST',{method:save,args:[{fastAction,signature:{name:signer,accepted:true,png}}]});
        assert.equal(r.code,400);
        assert.equal(r.data.field,'signature');
      }
    }
    for(const name of [null,'   ','123 123','אחד','אחד   -']){
      const r=await run('POST',{method:save,publicToken:'test',args:[{signature:{name}}]},false);
      assert.equal(r.code,400);
      assert.equal(r.data.field,'signer-name');
    }
    assert.equal(before,calls);
    await sign();
    await submit();
    await opened('#success');
    assert.equal(accepted.signature.name,signer);
    assert.equal(signingError(accepted.signature),null);
    assert.ok(uploaded.vaccine[0].encoded && uploaded.dog[0].encoded);
    if(mobile){
      assert.equal(accepted.fastAction,'accept');
      await page.waitForFunction(()=>document.querySelector('#filing-status').textContent.includes('התיוק הושלם'),{timeout:5500});
      assert.ok(pdfRequested && filed);
    }
    await click('#open-saved');
    await opened('#record-screen');
    assert.ok((await text('#record-values')).includes(signer));
    await click('#edit-record');
    await opened('#intake-screen');
    assert.equal(await visible('#signing'),false);
    assert.equal(await value('#question-1'),dog);
    assert.equal(await value('#question-14'),owner);
    await page.type('#question-1',' א');
    await submit();await opened('#success');
    assert.equal(edits,1);
    await click('#search-button');await page.type('#query',dog);await click('#search-submit');
    await opened('#search-results li');
    assert.equal(searches,1);
    await click('#new-form');
    await click('#edit-declaration');
    await page.type('#declaration-draft',' בדיקה');
    await click('#save-declaration');
    await opened('#declaration-feedback');
    assert.ok(changed.includes('בדיקה'));
    assert.equal(signingError({...accepted.signature,accepted:false}).field,'accept-terms');
    const invalidPdf=await run('POST',{method:save,args:[{requestId:'test',fastAction:'pdf',
      snapshot:{signature:{...accepted.signature,png:blanks[0]}}}]});
    assert.equal(invalidPdf.data.field,'signature');
    const good=await run('POST',{method:save,publicToken:'test',args:[{...accepted,fastAction:'accept'},uploaded]},false);
    assert.equal(good.code,200);
    if(mobile){
      const guest=await browser.newPage();
      await guest.setViewport({width:360,height:800,hasTouch:true,isMobile:true});
      await guest.setRequestInterception(true);
      guest.on('request',async req=>{
        if(req.url()!==site+'/zamirdogs'||req.method()!=='GET')return req.abort();
        const response=await run('GET',null,false);
        return req.respond({status:200,contentType:'text/html; charset=utf-8',body:response.body});
      });
      await guest.goto(site+'/zamirdogs',{waitUntil:'domcontentloaded'});
      assert.ok(await guest.$eval('#staff-nav',el=>el.hidden));
      assert.ok(await guest.$eval('#edit-declaration',el=>el.hidden));
      await guest.close();
    }
    assert.deepEqual(errors,[]);
  }
  await page.close();
  console.log('PASS',mobile?'phone with touch':'desktop', 'title, order, access, server and canvas validation, save, reopen, edit, files, search, declaration');
}

// Read the anonymous page only. Deliver a candidate page with the same public
// field definitions in memory. Never send a filled form or retain a guest token.
async function publicCheck(browser, published) {
  const url = site+'/zamirdogs';
  const resp = await fetch(url, {redirect:'error',signal:AbortSignal.timeout(30000)});
  assert.ok(resp.ok);
  let html = await resp.text();
  if (!published) {
    const configuration = html.match(/const config = (\{.*\});\s+const byId = /);
    if (!configuration) throw Error('Unexpected public page format');
    const publicFields = JSON.parse(configuration[1]);
    if (publicFields.publicForm!==true) throw Error('Expected an anonymous form');
    publicFields.publicToken='test';
    publicFields.requestId='test';
    const template = require('node:fs').readFileSync(require.resolve('../api/_lib/zamir-intake-template.html'),'utf8');
    html = template.replace('/* FORM_CONFIGURATION */ null',()=>JSON.stringify(publicFields).replace(/</g,'\\u003c'));
  }
  for (const width of [1366,390,320]) {
    const p=await browser.newPage();
    await p.setViewport({width,height:840,hasTouch:width<500,isMobile:width<500});
    let postAttempts=0;
    await p.setRequestInterception(true);
    p.on('request',req=>{
      if(req.url()===url && req.method()==='GET' && req.isNavigationRequest())
        return req.respond({status:200,contentType:'text/html; charset=utf-8',body:html});
      if(req.method()==='POST')postAttempts++;
      return req.abort();
    });
    await p.goto(url,{waitUntil:'domcontentloaded'});
    const ok=await p.evaluate(()=>{
      const q=s=>document.querySelector(s);
      return document.title.startsWith('הסכם קבלת אורחים') &&
        q('h1').textContent==='הסכם קבלת אורחים' &&
        q('#staff-fields section h2').textContent==='פרטי הכלב' &&
        q('#section-links a').textContent==='פרטי הכלב' &&
        q('#staff-fields section:nth-child(2) h2').textContent==='פרטי הבעלים' &&
        !!q('#staff-fields section:first-child #dog-upload') &&
        !!q('#staff-fields section:nth-child(2) #identity-upload') &&
        q('#staff-nav').hidden && q('#edit-declaration').hidden && !q('#staff-login').hidden &&
        !q('#signing').hidden && q('#signer-name').required && q('#accept-terms').required &&
        document.documentElement.scrollWidth<=innerWidth+1;
    });
    assert.ok(ok,'Guest layout and privileges at width '+width);
    await p.click('#submit-intake');
    assert.ok(await p.$eval('#signer-name-error',e=>e.textContent.includes('שם פרטי')));
    assert.ok(await p.$eval('#signature-pad-error',e=>e.textContent.includes('לחתום')));
    assert.equal(postAttempts,0);
    await p.close();
  }
}

(async()=>{
  const runtime = !process.env.CHROME_BIN ? (await import('@sparticuz/chromium')).default : null;
  const browser=await chrome.launch(runtime
    ? {executablePath:await runtime.executablePath(),args:runtime.args.filter(arg=>arg!=='--single-process'),headless:'shell'}
    : {executablePath:process.env.CHROME_BIN||'/usr/bin/google-chrome',headless:true});
  try {await check(browser,false);await check(browser,true);await publicCheck(browser,process.argv.includes("--published"))}finally {await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});

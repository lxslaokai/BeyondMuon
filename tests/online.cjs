// Packaged page only. A synthetic MessagePort models replies, never the real Android keystore or network.
const {chromium}=require('playwright');
const {resolve,join}=require('node:path');
const {readFileSync,mkdirSync}=require('node:fs');
const assert=require('node:assert/strict');
const origin='https://appassets.androidplatform.net/index.html';
const html=readFileSync(resolve(process.argv[2]),'utf8');
const out=resolve(process.argv[3]||'runs/online-check');mkdirSync(out,{recursive:true});
const key='beyondmuon.research.v1';
let browser;
async function test(){
  browser=await chromium.launch({channel:process.env.UI_BROWSER||(process.platform==='win32'?'msedge':undefined)});
  const ctx=await browser.newContext({viewport:{width:360,height:734},isMobile:true,hasTouch:true,colorScheme:'dark',offline:true});
  const p=await ctx.newPage(),external=[],errors=[];p.setDefaultTimeout(3500);
  p.on('pageerror',e=>errors.push(e.message));
  await p.route('**/*',r=>{
    if(r.request().url().split('#')[0]===origin&&r.request().isNavigationRequest())return r.fulfill({contentType:'text/html; charset=utf-8',body:html});
    external.push(r.request().url());return r.abort();
  });
  const tap=s=>p.tap(s), shot=n=>p.screenshot({path:join(out,n+'.png')});
  const fit=async()=>assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
  const wait=async op=>{await p.waitForFunction(op=>window.sent.at(-1)?.op===op,op);return p.evaluate(()=>window.sent.at(-1));};
  const reply=(id,fields)=>p.evaluate(msg=>window.mock.postMessage(JSON.stringify(msg)),{id,...fields});
  const connect=async()=>{
    await p.evaluate(()=>{
      const c=new MessageChannel();window.mock=c.port1;window.sent=[];
      c.port1.onmessage=e=>window.sent.push(JSON.parse(e.data));
      window.postMessage('bm:research:1',location.origin,[c.port2]);
    });
    await wait('status');await reply(0,{type:'status',key:'none'});
  };
  await p.goto(origin);await p.waitForSelector('#localNew');
  await p.evaluate(key=>localStorage.setItem(key,JSON.stringify([{query:'矩阵逆平方根',note:'PRIVATE_NOTE',time:1}])),key);
  await p.reload();await p.waitForSelector('#onlineNew');await connect();await shot('home');
  await tap('[data-open-record]');assert.equal(await p.inputValue('#localNote'),'PRIVATE_NOTE');
  await tap('[data-page=home]');await tap('#onlineNew');await fit();await shot('query');
  assert.deepEqual(await p.evaluate(()=>window.sent.map(x=>x.op)),['status']);
  await p.fill('#webQuery','matrix inverse square root');await tap('#webRun');
  const q=await wait('search');assert.deepEqual(Object.keys(q).sort(),['id','op','query']);
  const papers=[{title:'Matrix methods <img src=x>',year:'2024',venue:'Synthetic test',doi:'10.1234/test'}];
  await reply(q.id,{type:'results',papers});await p.waitForSelector('.net-paper');
  assert.equal(await p.locator('img').count(),0);await tap('#aiRun');await wait('configure');
  await reply(0,{type:'status',key:'saved'});await p.waitForFunction(()=>document.querySelector('#aiRun')?.textContent.includes('生成'));
  for(const message of ['DeepSeek 401：密钥未通过验证。请核对是否为开放平台的完整 API Key。','DeepSeek 403：访问被拒绝。请检查账号权限或网络访问限制。']){
    await tap('#aiRun');const denied=await wait('report');
    assert.equal(denied.snapshot,q.id);
    await reply(denied.id,{type:'authError',message});
    await p.locator('#webState').getByText(message,{exact:true}).waitFor();await fit();
    assert.equal(await p.locator('.net-paper').count(),1);
    assert.equal(await p.locator('.net-report').count(),0);
    assert.equal(await p.evaluate(()=>window.sent.at(-1).op),'report');
    await shot('mock-'+message.match(/\d{3}/)[0]);
    await tap('#webState [data-check-key]');assert.deepEqual(await wait('checkKey'),{op:'checkKey'});
    await tap('#webState [data-config-key]');assert.deepEqual(await wait('configure'),{op:'configure'});
  }
  console.log('PASS: authentication rejection preserves sources, manual native check and replacement send no data');
  await tap('#aiRun');const ai=await wait('report');assert.deepEqual(Object.keys(ai).sort(),['id','op','snapshot']);
  assert.equal(ai.snapshot,q.id);await reply(ai.id,{type:'report',report:{leads:[{paper:1,text:'模拟阅读建议 <script>测试'}],next:'回查原文'}});
  await p.waitForSelector('.net-report');await fit();await shot('mock-report');
  await tap('#webCopy');assert.match(await p.inputValue('#localCopy'),/10\.1234\/test/);await tap('#close');
  assert.ok(!(await p.evaluate(()=>JSON.stringify(window.sent))).includes('PRIVATE_NOTE'));
  console.log('PASS: synthetic port, explicit query, no notes/key transmitted, escaped paper and sourced report');
  for(const outcome of ['error','empty','cancel']){
    if(outcome!=='error'){
      await tap('[data-page=account]');await tap('[data-open-record="0"]');await p.waitForSelector('.net-report');
    }
    await p.fill('#webQuery','new '+outcome);await tap('#webRun');
    await p.waitForFunction(q=>window.sent.at(-1)?.query===q,'new '+outcome);
    const next=await wait('search');
    if(outcome==='cancel'){await tap('#webCancel');await wait('cancel');}
    else await reply(next.id,outcome==='empty'?{type:'results',papers:[]}:{type:'error',message:'网络错误'});
    await p.waitForFunction(()=>!document.querySelector('#webRun').disabled);
    assert.equal(await p.locator('.net-paper,.net-report,#aiRun,#webCopy').count(),0,'stale results after '+outcome);
    assert.equal(await p.inputValue('#webQuery'),'new '+outcome);
    assert.equal(await p.evaluate(k=>JSON.parse(localStorage.getItem(k))[0].online.report.next,key),'回查原文');
  }
  console.log('PASS: new failed, empty and cancelled searches detach previous results without deleting saved reports');
  await p.reload();await tap('[data-page=account]');await p.waitForSelector('[data-open-record]');await tap('[data-open-record="0"]');
  await p.waitForSelector('.net-report');assert.match(await p.innerText('.net-report'),/回查原文/);
  await connect();await tap('[data-page=account]');await shot('account');
  assert.equal(await p.locator('[data-check-key]:visible').count(),0);
  await reply(0,{type:'status',key:'session'});await tap('[data-check-key]');
  assert.deepEqual(await wait('checkKey'),{op:'checkKey'});
  await reply(0,{type:'status',key:'none'});await p.locator('[data-check-key]').waitFor({state:'hidden'});
  assert.equal(await p.locator('[data-open-record]').count(),2);await tap('[data-open-record="1"]');
  assert.equal(await p.inputValue('#localNote'),'PRIVATE_NOTE');
  await tap('[data-page=home]');await tap('#onlineNew');await p.fill('#webQuery','matrix inverse square root');await tap('#webRun');
  await p.waitForSelector('#replacePaper');await tap('#close');
  assert.deepEqual(await p.evaluate(()=>window.sent.map(x=>x.op)),['status','checkKey']);
  await p.fill('#webQuery','alpha');await tap('#webRun');
  const first=await wait('search');await tap('#webCancel');await wait('cancel');await reply(first.id,{type:'results',papers});
  await p.fill('#webQuery','beta');await tap('#webRun');const second=await wait('search');
  await reply(second.id,{type:'error',message:'连接超时'});await p.getByText('连接超时',{exact:false}).first().waitFor();
  assert.equal(await p.locator('.net-paper').count(),0);
  for(const [width,height] of [[320,568],[360,734],[780,360]]){
    await p.setViewportSize({width,height});await fit();await tap('[data-page=account]');await fit();await tap('[data-page=study]');
  }
  assert.deepEqual(external,[]);assert.deepEqual(errors,[]);
  console.log('PASS: offline history, legacy note preserved, cancellation, stale message, failure, three viewports');
}
test().catch(e=>{console.error(e);process.exitCode=1;}).finally(()=>browser?.close());

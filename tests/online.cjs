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

  // Six synthetic records exercise the source buttons below the first screen without a model call.
  await p.setViewportSize({width:360,height:734});
  await tap('[data-page=home]');await tap('#onlineNew');
  await reply(0,{type:'status',key:'session'});
  await p.fill('#webQuery','matrix iteration demo');await tap('#webRun');
  const six=Array.from({length:6},(_,i)=>({title:`Synthetic matrix iteration study ${i+1}`,year:'2024',venue:'Fixture',doi:`10.1234/demo-${i+1}`}));
  // The previous message can still be the failed beta search until the new port event arrives.
  await p.waitForFunction(()=>window.sent.at(-1)?.query==='matrix iteration demo');
  const search=await wait('search');await reply(search.id,{type:'results',papers:six});
  await tap('#aiRun');const request=await wait('report');assert.equal(request.snapshot,search.id);
  const leads=[1,2,6].map(paper=>({paper,text:`模拟建议 ${paper}：查阅原文，核对矩阵归一化方式、迭代次数和收敛条件。`}));
  await reply(request.id,{type:'report',report:{leads,next:'逐项核对来源'}});
  await p.getByText('阅读报告已保存到本机',{exact:true}).waitFor();await fit();
  assert.match(await p.innerText('.net-report'),/仅依据题录，未读全文/);
  assert.equal(await p.innerText('#aiRun'),'重新生成');
  await shot('mock-six');
  for(const {paper,text} of leads){
    const source=`[data-source="${paper}"]`;
    assert.equal(await p.innerText(source+' + p'),text);
    await p.locator(source).evaluate(b=>b.scrollIntoView({block:'center'}));
    await tap(source);
    const target=p.locator(`#ref${paper} h3`);
    assert.equal(await target.innerText(),six[paper-1].title);
    await p.waitForFunction(id=>{
      const r=document.querySelector('#ref'+id+' h3').getBoundingClientRect();
      return r.top>=0 && r.bottom<=document.querySelector('#dock').getBoundingClientRect().top;
    },paper);
  }
  await tap('#webCopy');const exported=await p.inputValue('#localCopy');await tap('#close');
  for(const {paper,text} of leads)assert.ok(exported.includes(`- [${paper}] ${text}`));
  six.forEach((item,i)=>assert.ok(exported.includes(`[${i+1}] ${item.title} · Fixture · 2024\nhttps://doi.org/${item.doi}`)));
  await p.reload();await tap('[data-page=account]');await tap('[data-open-record="0"]');
  await p.waitForSelector('.net-report');assert.equal(await p.locator('#aiRun').count(),0);
  await tap('#webCopy');assert.equal(await p.inputValue('#localCopy'),exported);
  assert.deepEqual(external,[]);assert.deepEqual(errors,[]);
  console.log('PASS: synthetic six-paper report, visible source targets 1/2/6, matching DOI list and identical offline Markdown preview after reload');

  await tap('#close');await connect();await tap('[data-page=home]');await tap('#onlineNew');await reply(0,{type:'status',key:'saved'});
  await tap('#importPdf');const pdf=await wait('pdf');assert.equal(pdf.snapshot,0);
  const docs=[{title:'Document with a long descriptive name beyond the mobile viewport',kind:'pdf',venue:'共 2 页',year:'',parts:[{label:'第 2 页',text:'A short synthetic excerpt.'}]}];
  await reply(pdf.id,{type:'results',papers:docs});await p.waitForSelector('#ref1');await tap('#addExcerpt');
  assert.ok(await p.locator('.lens-row h3 small').first().evaluate(el=>{
    const range=document.createRange();range.selectNodeContents(el);return range.getClientRects().length===1;
  }),'source number wrapped');
  await p.fill('#excerptTitle','Hand copy');await p.fill('#excerptPage','4');await p.fill('#excerptText','This is a manual excerpt.');await tap('#addManual');
  const manual=await wait('manual');assert.equal(manual.snapshot,pdf.id);
  docs.push({title:'Hand copy',kind:'manual',year:'',venue:'手动摘录',parts:[{label:'手录第 4 页',text:'This is a manual excerpt.'}]});
  await reply(manual.id,{type:'results',papers:docs});await p.waitForSelector('#ref2');
  const before=await p.evaluate(()=>window.sent.length);
  await tap('[data-lens-tab="check"]');await p.fill('#lensTerms','synthetic\nmanual');await tap('#lensRun');
  assert.match(await p.innerText('#lensFinding'),/分散命中/);await fit();await shot('lens');
  await tap('#webCopy');assert.match(await p.inputValue('#localCopy'),/分散命中/);await tap('#close');
  await tap('#lensPatent');await p.fill('#claimPublication','US123456B2');await p.fill('#claimText','1. A synthetic system with a sensor.\n2. The system of claim 1, with manual control.');await tap('#claimSave');
  assert.match(await p.innerText('#lensFinding'),/引用链/);await fit();await shot('linked');
    await tap('#lensArchive');await p.fill('#caseName','Mobile study');await tap('#caseSave');await p.waitForSelector('.case-event');
    await fit();await tap('#caseExport');assert.match(await p.inputValue('#localCopy'),/US123456B2/);await tap('#close');
    console.log('PASS: Android local evidence archive and timeline copy without native request');
  await tap('#webCopy');assert.match(await p.inputValue('#localCopy'),/P2 → P1/);await tap('#close');
  await tap('#lensPatent');await p.fill('#claimPublication','US234567B2');
  await p.fill('#claimText',Array.from({length:22},(_,i)=>`${i+1}. ${'<'.repeat(3900)}`).join('\n'));
  await tap('#claimSave');await tap('#webExport');await p.waitForSelector('#localCopy');
  assert.ok((await p.inputValue('#localCopy')).length>180000);await tap('#close');
  await tap('#lensReset');await tap('#lensClear');await tap('[data-lens-tab="read"]');assert.equal(await p.evaluate(()=>window.sent.length),before);
  console.log('PASS: offline Android comparison, independent sources, local copy and no native request');
  await tap('#aiRun');
  const gen=await wait('report');assert.equal(gen.snapshot,manual.id);
  const point={text:'核对两份摘录的实验条件。',refs:['1.1','2.1']};
  const report={comparison:point,limitations:point,hypothesis:point,test:point,turns:[],contrasts:[{...point,relation:'insufficient',quotes:['synthetic excerpt','a manual excerpt']}]};
  await reply(gen.id,{type:'report',report});await p.waitForSelector('#followQuestion');
  await tap('.ev-literal[data-cite="2.1"]');assert.equal(await p.innerText('#part2-1 mark'),'a manual excerpt');await fit();
  await p.locator('[data-cite="2.1"]').first().tap();await p.waitForSelector('#part2-1.is-focused');
  await p.fill('#followQuestion','如何核对？');await tap('#askRun');const ask=await wait('ask');
  assert.deepEqual(Object.keys(ask).sort(),['id','op','question','snapshot']);assert.equal(ask.snapshot,manual.id);
  report.turns.push({...point,question:ask.question});await reply(ask.id,{type:'report',report});
  await p.getByText('追问 1 · 如何核对？').waitFor();
  assert.ok(await p.locator('.ev-point').last().evaluate(el=>el.getBoundingClientRect().top<document.querySelector('#dock').getBoundingClientRect().top),'new reply is offscreen');
  await shot('follow');
  for(const [width,height] of [[320,568],[780,360],[360,734]]){await p.setViewportSize({width,height});await fit();}
  await p.clock.install();await tap('#webExport');const doc=await wait('export');assert.match(doc.text,/手录第 4 页/);assert.match(doc.text,/如何核对？/);
  await p.clock.fastForward(181000);
  assert.equal(await p.isDisabled('#webExport'),true,'system file chooser incorrectly timed out');
  await reply(doc.id,{type:'saved'});await p.getByText('Markdown 文件已保存',{exact:true}).waitFor();
  console.log('PASS: system file chooser can return successfully after 181 seconds');
  await p.reload();await tap('[data-page=account]');await tap('[data-open-record="0"]');
  await p.getByText('追问 1 · 如何核对？').waitFor();assert.equal(await p.locator('#askRun').count(),0);
  await tap('#webCopy');assert.equal(await p.inputValue('#localCopy'),doc.text);assert.deepEqual(errors,[]);assert.deepEqual(external,[]);
  console.log('PASS: PDF and manual evidence, two-source comparison, citation jump, bounded question payload, export and history');
}
test().catch(e=>{console.error(e);process.exitCode=1;}).finally(()=>browser?.close());

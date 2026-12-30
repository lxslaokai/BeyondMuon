// Real loopback service and reader; synthetic search, indexed claims and DOI provider.
const assert=require('node:assert/strict');
const {spawn}=require('node:child_process');
const {once}=require('node:events');
const {createInterface}=require('node:readline');
const {resolve,join}=require('node:path');
const {readFileSync,mkdirSync}=require('node:fs');
const {chromium}=require('playwright');
const root=resolve(__dirname,'..'),out=resolve(process.argv[2]||'runs/batch-ui');mkdirSync(out,{recursive:true});
const fixture=String.raw`
import os, tempfile, json
from urllib.error import HTTPError
from agent import web,reading,sources,patents,research
def search(source,q):
    if source=='crossref': return [('Matrix optimizer: sample '+name,'https://doi.org/10.1234/'+name,'2025','Synthetic evidence.') for name in ['alpha','beta','gamma','delta','epsilon','zeta']]
    if source=='s2pat': return [('Matrix optimizer: indexed sample',patents.detail('ZZ123456A1'),'2025','Synthetic patent.')]
    return []
def enrich(p):
    assert set(p)=={'doi','parts'} and not p['parts']
    return dict(pmcid='PMC23',parts=[dict(label='正文第 2 段',text='We apply a gated encoder. We compare against neighbor sampling.')])
attempts=0
def fetch(url):
    global attempts
    assert url==patents.detail('ZZ123456A1')
    attempts+=1
    if attempts==1: raise HTTPError(url,503,'secret fixture details',{},None)
    return json.dumps(dict(ucid='ZZ123456A1',claims='1. A device comprising a gated encoder.\n2. A device of claim 1, using neighbor sampling.')).encode()
sources.search=search
reading.enrich=enrich
reading.fetch=fetch
with tempfile.TemporaryDirectory() as temp:
    os.environ['LOCALAPPDATA']=temp
    data=research.investigate('matrix optimizer',None,lambda e:None,__import__('threading').Event())
    for r in data['papers']+data['patents']:
        r['relevance'].update(level='priority',label='优先复核')
    data['ideas'][0]['title']='合成示例 · 优化步骤与采样方法'
    with web.make_server(0) as server:
        key='ab'*8
        server.jobs.entries[key]=dict(id=key,status='done',topic=data['topic'],result=data,events=[],created=data['utc'])
        print(f'http://127.0.0.1:{server.server_port}/?job={key}&review=1&analysis=1#desktop',flush=True)
        server.serve_forever(.05)
`;
async function test(){
  const server=spawn(process.env.PYTHON||'python',['-u','-c',fixture],{cwd:root,windowsHide:true,env:{...process.env,PYTHONUTF8:'1'}});
  const exit=once(server,'exit');server.stderr.pipe(process.stderr);
  let browser,base;
  try{
    const [url]=await Promise.race([once(createInterface({input:server.stdout}),'line'),exit]);
    base=new URL(url).origin;
    browser=await chromium.launch({channel:process.platform==='win32'?'msedge':undefined});
    const p=await browser.newPage({viewport:{width:1440,height:920}}),errors=[],posts=[];
    p.setDefaultTimeout(5500);p.on('pageerror',e=>errors.push(e.message));
    p.on('request',r=>{if(r.method()==='POST')posts.push(r);if(new URL(r.url()).origin!==base)errors.push('offsite');});
    const selected=()=>p.locator('#batchPanel input:checked').evaluateAll(xs=>xs.map(x=>x.value).sort());
    async function sizes(label){
      for(const width of [320,390,768,1024,1440]){
        await p.setViewportSize({width,height:900});
        if(label==='preview')assert.ok(await p.locator('#batchFilter').evaluate(el=>{
          const a=el.getBoundingClientRect(),b=el.parentElement.getBoundingClientRect();
          return a.top>=b.top&&a.bottom<=b.bottom;
        }),`search input outside field ${width}`);
        assert.ok(await p.evaluate(()=>[document.documentElement,...document.querySelectorAll('#modal,#reviewPanel,#batchPanel,#batchList,#ivCross,.iv-content')]
          .every(n=>n.scrollWidth<=n.clientWidth+1)),`${label} overflow ${width}`);
        if([390,1440].includes(width))await p.screenshot({path:join(out,`${label}-${width}.png`)});
      }
    }
    await p.goto(url);await p.waitForSelector('#ivMatrix');assert.equal(await p.locator('#batchOpen').count(),1,'missing batch entry');
    await p.click('#reviewEdit');await p.fill('#reviewTerms','gated encoder\nneighbor sampling');await p.click('#reviewApply');
    await p.click('#batchOpen');await p.waitForSelector('#batchStart');assert.deepEqual(await selected(),['P01','P02','T01']);
    await p.uncheck('#batchPanel input[value="P02"]');assert.deepEqual(await selected(),['P01','T01']);
    await sizes('preview');await p.click('#batchBack');assert.equal(posts.length,0);
    await p.click('#batchOpen');await p.click('#batchStart');await p.waitForSelector('#batchCompare');
    assert.equal(posts.length,3);assert.match(await p.innerText('#batchPanel'),/503/);
    await p.screenshot({path:join(out,'partial.png')});
    await p.click('#batchRetry');await p.waitForSelector('#batchStart');assert.deepEqual(await selected(),['T01']);
    assert.equal(posts.length,3);await p.click('#batchStart');await p.click('#batchCompare');await p.waitForSelector('#ivCross');
    assert.equal(posts.length,4);assert.match(await p.innerText('#ivCross'),/2 → 1/);
    assert.match(await p.innerText('#ivCross'),/比较或举例/);await sizes('cross');
    await p.click('#ivCross [data-cross="T01:2"] [data-proof]');assert.match(await p.innerText('#ivContext'),/T01 · 权利要求 1/);
    await p.click('#ivBack');await p.locator('#ivCross [data-cross="P01"] [data-proof]').last().click();
    assert.match(await p.innerText('#ivContext'),/P01 · 正文第 2 段/);await p.click('#ivBack');
    const download=p.waitForEvent('download');await p.click('#ivExport');const md=readFileSync(await (await download).path(),'utf8');
    assert.match(md,/批次记录/);assert.match(md,/503/);assert.match(md,/交叉比对/);assert.doesNotMatch(md,/secret fixture details|abababababababab/);
    console.log('PASS: preview without POST, mixed 503, failed-only retry, multi-source comparison, exact claim and excerpt context, Markdown, five widths.');
    await p.click('[data-iv-tab=mechanism]');await p.waitForSelector('#mcPair');
    assert.match(await p.innerText('#ivMechanism'),/P01/);assert.match(await p.innerText('#ivMechanism'),/T01/);
    await p.click('[data-vote=comparable]');await p.click('[data-iv-tab=cross]');await p.click('[data-iv-tab=mechanism]');
    assert.equal(await p.getAttribute('[data-vote=comparable]','aria-pressed'),'true');
    for(const terms of ['neighbor sampling','gated encoder\nneighbor sampling']){
      await p.click('#reviewEdit');await p.fill('#reviewTerms',terms);await p.click('#reviewApply');
      if(terms==='neighbor sampling')assert.equal(await p.locator('#mcPair').count(),0);
    }
    assert.equal(await p.getAttribute('[data-vote=pending]','aria-pressed'),'true');
    assert.equal(posts.length,4);await p.click('[data-iv-tab=cross]');
    console.log('PASS: manual decisions survive view changes, reset after term edits, no extra requests.');
    for(const close of [false,true]){
      await p.click('#batchOpen');await p.waitForSelector('#batchStart');const before=posts.length;
      assert.ok((await selected()).length>=2);
      let release;const gate=new Promise(resolve=>{release=resolve;});
      await p.route('**/api/reading/original',async route=>{await gate;await route.continue();},{times:1});
      const req=p.waitForRequest('**/api/reading/original');await p.click('#batchStart');await req;
      const finish=p.waitForResponse('**/api/reading/original');
      if(close)await p.keyboard.press('Escape');else await p.click('#batchStop');
      release();await finish;
      if(close){await p.waitForSelector('#reviewPanel',{state:'detached'});await p.click('[data-innovation="0"]');await p.waitForSelector('#ivCross');}
      else{await p.waitForSelector('#batchCompare');assert.match(await p.innerText('#batchPanel'),/已停止/);await p.click('#batchCompare');}
      assert.equal(await p.locator('#ivCross [data-cross]').count(),close?5:4);
      assert.equal(posts.length,before+1);
    }
    for(const r of posts){assert.equal(r.url(),base+'/api/reading/original');assert.deepEqual(Object.keys(r.postDataJSON()).sort(),['confirmed','job','ref']);assert.equal(r.postDataJSON().confirmed,true);}
    assert.deepEqual(errors,[]);
    console.log('PASS: stop and Escape during pending request, no subsequent dispatch; only confirmed job/ref, no model or offsite browser traffic.');
    await p.click('#batchOpen');await p.waitForSelector('#batchStart');
    const job=new URL(url).searchParams.get('job');
    const removal=await p.request.post(base+'/api/reading/forget',{headers:{Origin:base},data:{job,ref:'P01'}});
    assert.ok(removal.ok());
    await p.route('**/api/reading/originals?*',route=>route.fulfill({status:503,json:{error:'sync unavailable'}}),{times:1});
    await p.click('#batchStart');await p.waitForSelector('#batchNotice:not(:empty)');
    assert.equal(await p.locator('#batchCompare').count(),0,'no stale evidence after failed sync');
    assert.equal(await p.locator('#ivExport:visible').count(),0);
    const beforeSync=posts.length;await p.click('#batchSync');await p.click('#batchCompare');
    assert.equal(await p.locator('#ivCross [data-cross=P01]').count(),0);
    assert.equal(posts.length,beforeSync);
    console.log('PASS: stale original removed elsewhere, failed synchronization blocks analysis, local re-sync does not repeat any read.');
  }finally{
    if(browser)await browser.close();
    if(base){await fetch(base+'/api/exit',{method:'POST',headers:{Origin:base,'Content-Type':'application/json'},body:'{}'});await exit;}
    else if(server.exitCode===null)server.kill();
  }
}
test().catch(e=>{console.error(e);process.exitCode=1});

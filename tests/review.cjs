// Browser contract: real local PDF extraction and loopback server; no external lookups.
const assert=require('node:assert/strict');
const {spawn,execFileSync}=require('node:child_process');
const {once}=require('node:events');
const {createInterface}=require('node:readline');
const {resolve,join}=require('node:path');
const {readFileSync,mkdirSync}=require('node:fs');
const {chromium}=require('playwright');
const root=resolve(__dirname,'..'),out=resolve(process.argv[2]||'runs/review');mkdirSync(out,{recursive:true});
const python=process.env.PYTHON||'python';
const fixture=`
import os,tempfile
from urllib.error import HTTPError
from agent import web,reading,sources,patents
from tests.test_patent_search import fake
def search(source,q):
    if source=='crossref': return [('Evidence from a local document','https://doi.org/10.1234/example','2021','Only a sample abstract.')]
    if source=='s2pat': return [('Matrix optimizer',patents.detail('US123456A1'),'2022','A synthetic title.')]
    return []
def fetch(url):
    if 'ebi.ac.uk' in url: raise HTTPError(url,503,'not available',{},None)
    return fake(url)
sources.search=search
reading.fetch=fetch
with tempfile.TemporaryDirectory() as temp:
    os.environ['LOCALAPPDATA']=temp
    web.main()
`;
async function test(){
  const server=spawn(python,['-u','-c',fixture,'--no-browser','--port','0'],{cwd:root,windowsHide:true,env:{...process.env,PYTHONUTF8:'1'}});
  const exit=once(server,'exit');server.stderr.pipe(process.stderr);
  let browser,base;
  try{
    const [line]=await Promise.race([once(createInterface({input:server.stdout}),'line'),exit]);
    base=String(line).match(/http:\/\/127\.0\.0\.1:\d+/)[0];
    browser=await chromium.launch({channel:process.platform==='win32'?'msedge':undefined});
    const p=await browser.newPage({viewport:{width:1440,height:900}}),errors=[],sent=[];
    p.setDefaultTimeout(5500);p.on('pageerror',e=>errors.push(e.message));
    p.on('request',r=>{if(r.method()==='POST')sent.push(r);if(new URL(r.url()).hostname!=='127.0.0.1')errors.push('offsite');});
    await p.goto(base+'/#desktop');await p.waitForSelector('#toIdeas');
    assert.equal(await p.locator('#innovationExample').count(),1,'missing offline comparison example');
    await p.click('#innovationExample');await p.waitForSelector('#ivMatrix');
    assert.match(await p.innerText('#dialogTitle'),/合成示例/);
    assert.match(await p.innerText('#ivRanking'),/2 → 1/);
    assert.equal(await p.locator('.iv-hypothesis').count(),0);
    await p.click('#ivMatrix [data-proof="0"]');assert.match(await p.innerText('#ivContext'),/权利要求 1/);
    await p.click('#ivBack');await p.screenshot({path:join(out,'example-chain.png')});
    await p.selectOption('#ivExampleCase','split');
    assert.doesNotMatch(await p.innerText('#ivRanking'),/2 → 1|2\/2/);
    assert.match(await p.innerText('.iv-hypothesis'),/待验证组合/);
    await p.click('[data-iv-tab=trial]');assert.equal(await p.locator('.iv-arms p').count(),4);
    await p.click('[data-iv-tab=draft]');assert.match(await p.innerText('#ivDraft'),/替代假设/);
    const example=p.waitForEvent('download');await p.click('#ivExport');
    const sample=readFileSync(await (await example).path(),'utf8');
    assert.match(sample,/^# .*合成示例/);assert.match(sample,/不能作为查新证据/);
    assert.doesNotMatch(sample,/https?:\/\//);assert.equal(sent.length,0);
    await p.keyboard.press('Escape');
    assert.deepEqual(await (await p.request.get(base+'/api/jobs')).json(),[]);
    console.log('PASS: isolated synthetic demo, same terms with and without a dependency, candidate veto, export label and zero jobs.');
    assert.equal(await p.locator('[data-method]').count(),3);
    await p.click('[data-method=Candidate]');await p.click('#compare');
    await p.waitForSelector('#winner');
    assert.equal(await p.innerText('#winner'),'候选方案');
    await p.selectOption('#margin','0');
    await p.waitForFunction(()=>document.querySelector('#winner')?.textContent==='基线');
    for(const tab of ['papers','ideas','overview']){
      await p.click('[data-tab='+tab+']');
      assert.doesNotMatch(await p.innerText('#content'),/undefined|NaN/);
    }
    await p.click('#showTrace');await p.waitForSelector('#modal[open]');await p.click('#close');
    console.log('PASS: three synthetic variants, threshold changes and local demo tabs');
    await p.click('#live');await p.fill('#topic','matrix optimizer');await p.press('#topic','Enter');
    await p.waitForSelector('[data-level]');await p.click('[data-tab=ideas]');
    assert.ok(await p.locator('[data-original]').count()>=2,'each idea needs a review entry');
    assert.ok(await p.locator('[data-innovation]').count()>=2,'each idea needs a local analysis entry');
    await p.click('[data-innovation="0"]');await p.waitForSelector('#innovationPanel');
    assert.match(await p.innerText('#innovationPanel'),/尚无可比对原文/);
    assert.equal(sent.length,1,'opening analysis must not fetch documents');
    await p.click('#ivNext');await p.waitForSelector('#reviewFetch');
    await p.keyboard.press('Escape');
    await p.click('[data-original="0"]');await p.waitForSelector('#reviewSources [data-source-ref]');
    assert.equal(sent.length,1);assert.match(await p.innerText('#reviewPanel'),/仅题录/);
    await p.click('[data-source-ref=P01]');await p.click('#reviewFetch');await p.waitForSelector('#reviewError');
    assert.match(await p.innerText('#reviewError'),/503/);assert.equal(await p.locator('[data-witness]').count(),0);
    const input=execFileSync(python,['-c','import sys;from tests.test_reading import sample_pdf;sys.stdout.buffer.write(sample_pdf())'],{cwd:root,windowsHide:true});
    await p.setInputFiles('#reviewPDF',{name:'private-name.pdf',mimeType:'application/pdf',buffer:input});
    await p.waitForSelector('#reviewForget');await p.click('#reviewEdit');
    await p.fill('#reviewTerms','matrix optimizer\nmomentum');await p.click('#reviewApply');
    await p.click('[data-source-ref=T01]');await p.click('#reviewFetch');await p.waitForSelector('#reviewForget');
    assert.match(await p.innerText('#reviewDetail'),/单一引用链命中全部词/);
    assert.equal(await p.locator('#reviewError').count(),0);
    await p.locator('[data-witness]').first().click();await p.waitForSelector('#reviewContext mark');
    assert.match(await p.innerText('#reviewContext'),/权利要求 1/);assert.match(await p.innerText('#reviewContext mark'),/matrix optimizer/i);
    await p.click('#reviewBack');await p.screenshot({path:join(out,'claims.png')});
    for(const width of [320,390,768,1024,1440]){
      await p.setViewportSize({width,height:850});
      assert.ok(await p.evaluate(()=>[document.documentElement,document.querySelector('#modal'),document.querySelector('#reviewPanel')].every(n=>n.scrollWidth<=n.clientWidth+1)),`overflow ${width}`);
    }
    const dl=p.waitForEvent('download');await p.click('#reviewExport');
    const raw=readFileSync(await (await dl).path(),'utf8');assert.match(raw,/P01/);assert.match(raw,/US123456A1/);assert.match(raw,/权利要求 1/);
    assert.doesNotMatch(raw,/private-name|HTTP 503/);
    const before=sent.length;
    await p.click('#innovationOpen');await p.waitForSelector('#ivMatrix');
    assert.match(await p.innerText('#ivRanking'),/T01/);
    await p.click('[data-unit="T01:2"]');
    assert.match(await p.innerText('#ivMatrix'),/权利要求 1/);
    await p.locator('#ivMatrix [data-proof]').first().click();
    assert.match(await p.innerText('#ivContext mark'),/matrix optimizer/i);
    assert.match(await p.innerText('#ivContext'),/T01/);await p.click('#ivBack');
    await p.screenshot({path:join(out,'analysis.png')});
    await p.click('#ivSettings');
    await p.fill('#ivCondition','固定 <img onerror=bad>');await p.fill('#ivEffect','减少等待时间');
    await p.fill('#ivAction0','启用矩阵预处理');await p.fill('#ivMetric','耗时 ms');
    await p.selectOption('#ivDirection','lower');await p.fill('#ivThreshold','-1');await p.click('#ivApply');
    assert.match(await p.innerText('#ivError'),/正数/);
    await p.fill('#ivThreshold','1.25');await p.click('#ivApply');
    await p.click('[data-iv-tab=draft]');assert.match(await p.innerText('#ivDraft'),/减少等待时间/);
    assert.equal(await p.locator('#innovationPanel img').count(),0);
    await p.click('[data-iv-tab=trial]');assert.match(await p.innerText('#ivTrial'),/降低至少 1\.25/);
    for(const width of [320,390,768,1024,1440]){
      await p.setViewportSize({width,height:870});
      for(const tab of ['trial','draft','compare']){
        await p.click(`[data-iv-tab=${tab}]`);
        assert.ok(await p.evaluate(()=>[document.documentElement,...document.querySelectorAll('#modal,#reviewPanel,#innovationPanel,.iv-content,.iv-main')].every(n=>n.scrollWidth<=n.clientWidth+1)),`analysis overflow ${tab} ${width}`);
      }
      if(width===390)await p.screenshot({path:join(out,'analysis-mobile.png')});
    }
    const analysis=p.waitForEvent('download');await p.click('#ivExport');
    const md=readFileSync(await (await analysis).path(),'utf8');
    for(const term of ['启用矩阵预处理','降低至少 1.25','US123456A1','权利要求 1','未执行','&lt;img'])assert.ok(md.includes(term),term);
    assert.doesNotMatch(md,/<img|private-name|HTTP 503/);assert.equal(sent.length,before);
    await p.click('#ivSettings');await p.selectOption('#ivBase','T01');await p.click('#ivApply');
    assert.doesNotMatch(await p.innerText('#ivRanking'),/T01/);
    await p.selectOption('#reviewIdea','1');await p.waitForSelector('#ivSettings');await p.click('#ivSettings');
    assert.equal(await p.inputValue('#ivCondition'),'');
    console.log('PASS: counterevidence, claim context, local hypotheses, directional threshold, sanitized export, five widths and idea isolation.');
    await p.keyboard.press('Escape');await p.click('[data-original="1"]');await p.waitForSelector('#reviewEdit');
    await p.click('#reviewEdit');assert.doesNotMatch(await p.inputValue('#reviewTerms'),/momentum/);
    await p.keyboard.press('Escape');await p.click('[data-original="0"]');await p.waitForSelector('#reviewForget');
    await p.click('#reviewEdit');assert.match(await p.inputValue('#reviewTerms'),/momentum/);await p.click('#reviewApply');
    await p.click('#reviewForget');await p.click('#confirmForget');await p.waitForSelector('#reviewFetch');
    await p.click('#innovationOpen');await p.waitForSelector('#ivMatrix');
    assert.doesNotMatch(await p.innerText('#ivMatrix'),/权利要求 1/);
    assert.equal(await p.locator('#ivCompare option[value^="T01:"]').count(),0);
    assert.equal(sent.filter(r=>r.url().endsWith('/original')).length,2);
    for(const r of sent.filter(r=>r.url().endsWith('/original')))assert.deepEqual(Object.keys(r.postDataJSON()).sort(),['confirmed','job','ref']);
    assert.deepEqual(errors,[]);
    console.log('PASS: local PDF and 503 recovery, claim-chain jump, private terms isolated, export and removal, five widths; synthetic sources, no model.');
  }finally{
    if(browser)await browser.close();
    if(base){await fetch(base+'/api/exit',{method:'POST',headers:{Origin:base,'Content-Type':'application/json'},body:'{}'});await exit;}
    else if(server.exitCode===null)server.kill();
  }
}
test().catch(e=>{console.error(e);process.exitCode=1});

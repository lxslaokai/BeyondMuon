const {chromium}=require('playwright');
const assert=require('node:assert/strict');
const {spawn,execFileSync}=require('node:child_process');
const {once}=require('node:events');
const {createInterface}=require('node:readline');
const {mkdirSync,readFileSync}=require('node:fs');
const {join,resolve}=require('node:path');
const root=resolve(__dirname,'..'),out=resolve(process.argv[2]||'runs/test-topics');
const python=process.env.PYTHON||'python';
const fixture=`
from agent import web, topics, reading
from tests.test_patent_search import fake
from tests.test_topics import scan
from pathlib import Path
import os,tempfile
with tempfile.TemporaryDirectory() as tmp:
    os.environ['LOCALAPPDATA']=tmp
    cls=topics.Library
    def transport(url):
        if '/patent/outbound-citations/' in url:
            return fake('https://api.semanticscholar.org/graph/v1/patent/search?query=test')
        if '/citations?' in url:
            raise TimeoutError()
        return fake(url)
    reading.fetch=transport
    topics.Library=lambda: cls(Path(tmp)/'topics',lambda *a,**kw: scan(*a,**kw) if not kw.get('only_patents') else topics.catalog.scan(*a,**kw))
    web.main()
`;
async function test(){
  mkdirSync(out,{recursive:true});
  const server=spawn(python,['-u','-c',fixture,'--no-browser','--port','0'],{cwd:root,windowsHide:true});
  server.stderr.pipe(process.stderr);
  const exit=once(server,'exit');let browser,base;
  try{
    const [line]=await Promise.race([once(createInterface({input:server.stdout}),'line'),exit]);
    base=line.match(/http:\/\/127\.0\.0\.1:\d+/)[0];
    browser=await chromium.launch({channel:process.platform==='win32'?'msedge':undefined});
    const p=await browser.newPage({viewport:{width:1366,height:830}}),errors=[];
    p.setDefaultTimeout(4800);p.on('pageerror',e=>errors.push(e.message));
    p.on('request',r=>{if(/\/reading\/(report|ask)$/.test(r.url()))errors.push('paid');});
    await p.goto(base+'/?topics=1#deep');await p.fill('#topicQuery','matrix optimizer');
    await p.click('#onlyPatents');await p.waitForSelector('[data-claims]');
    assert.match(await p.innerText('#topicResults'),/US123456A1/);
    assert.match(await p.innerText('#topicResults'),/503/);
    assert.equal(await p.locator('[data-pick],#topicFollow').count(),0);
    await p.click('[data-claims]');await p.waitForSelector('#patentText');
    assert.match(await p.inputValue('#patentText'),/claim 1/);await p.click('#archivePatent');
    await p.fill('#caseName','Matrix');await p.click('#caseSave');await p.waitForSelector('.case-event');
    assert.match(await p.innerText('#body'),/US123456A1/);await p.click('#close');
    for(const width of [1366,820,390,320]){
      await p.setViewportSize({width,height:800});
      assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'patent overflow '+width);
      if(width===1366||width===390)await p.screenshot({path:join(out,`patent-${width}.png`)});
    }
    await p.setViewportSize({width:1366,height:830});
    await p.click('#topicNext');await p.waitForSelector('#topicPrev:enabled');
    assert.equal(await p.locator('[data-pick]').count(),0);
    await p.fill('#topicQuery','graph networks');
    await p.fill('#topicClaim','node sampling');await p.click('#topicSearch');
    await p.waitForSelector('#topicResults [data-pick]');
    assert.equal(await p.locator('[data-pick]').count(),3);
    assert.match(await p.innerText('#topicResults'),/503/);
    assert.match(await p.innerText('[data-view="patent"]'),/未查成/);
    await p.selectOption('#topicLevel','priority');
    assert.equal(await p.locator('[data-pick]').count(),2);
    assert.match(await p.innerText('#topicResults'),/优先复核/);
    await p.click('#topicClear');
    assert.equal(await p.locator('[data-pick]').count(),3);
    await p.selectOption('#topicLevel','priority');
    await p.locator('[data-pick]').first().check();
    await p.locator('[data-direction="patents"]').first().click();await p.waitForSelector('#linkBack');
    await p.waitForSelector('[data-claims]');await p.click('#linkBack');
    assert.equal(await p.inputValue('#topicLevel'),'priority');
    assert.ok(await p.locator('[data-pick]').first().isChecked());
    await p.locator('[data-direction="citations"]').first().click();await p.waitForSelector('#linkBack');
    assert.match(await p.innerText('#topicResults'),/超时/);await p.click('#linkBack');
    console.log('PASS: patent-only search, partial 503, next page, claims, citing patents, timeout, return with selection, four widths.');
    await p.click('#topicNext');await p.waitForSelector('#topicPrev:enabled');
    await p.click('#topicPrev');await p.waitForSelector('#topicFollow');
    await p.click('#topicFollow');await p.click('#followConfirm');await p.waitForSelector('#topicPause');
    await p.click('#topicRefresh');await p.waitForSelector('#topicPause:enabled');
    await p.click('#topicPause');await p.getByText('恢复追踪',{exact:true}).waitFor();
    const download=p.waitForEvent('download');await p.click('#topicExport');
    const text=readFileSync(await (await download).path(),'utf8');
    assert.match(text,/10.1234\/a/);assert.match(text,/503/);
    assert.match(text,/优先复核/);assert.match(text,/题名：graph/);
    await p.reload();await p.click('[data-tracked]');await p.waitForSelector('[data-pick]');
    assert.equal(await p.evaluate(()=>scrollY),0);
    for(const [w,h] of [[1366,850],[820,720],[390,844],[320,680]]){
      await p.setViewportSize({width:w,height:h});
      assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'overflow '+w);
      if(w===1366||w===390)await p.screenshot({path:join(out,`topic-${w}.png`)});
    }
    await p.locator('[data-pick]').nth(0).check();await p.locator('[data-pick]').nth(1).check();
    await p.click('#topicRead');await p.waitForSelector('#ref2');
    await p.click('#deepNew');
    const buffer=execFileSync(python,['-c','from tests.test_reading import sample_pdf; import sys; sys.stdout.buffer.write(sample_pdf())'],{cwd:root});
    await p.setInputFiles('#deepFile',{name:'sample.pdf',mimeType:'application/pdf',buffer});
    await p.click('[data-pages]');await p.fill('#pageFind','local');await p.waitForSelector('#pageHits mark');
    assert.deepEqual(errors,[]);console.log('PASS: five adapters, failure reporting, pagination, follow, pause, reload, export, four widths, selections, local PDF, no model.');
  }finally{
    await browser?.close();if(base){await fetch(base+'/api/exit',{method:'POST',headers:{Origin:base,'Content-Type':'application/json'},body:'{}'});await exit;}else server.kill();
  }
}
test().catch(err=>{console.error(err);process.exitCode=1;});

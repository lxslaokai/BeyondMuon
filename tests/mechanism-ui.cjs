const assert=require('node:assert/strict'),{spawn}=require('node:child_process');
const {once}=require('node:events'),{createInterface}=require('node:readline');
const {resolve,join}=require('node:path'),{mkdirSync,readFileSync}=require('node:fs');
const {chromium}=require('playwright');
const out=resolve(process.argv[2]||'runs/mechanism-ui');mkdirSync(out,{recursive:true});
const fixture=`
import os,tempfile
from agent import web
with tempfile.TemporaryDirectory() as temp:
    os.environ['LOCALAPPDATA']=temp
    with web.make_server(0) as server:
        print(f'http://127.0.0.1:{server.server_port}',flush=True)
        server.serve_forever(.05)
`;
async function run(){
  const server=spawn(process.env.PYTHON||'python',['-u','-c',fixture],{cwd:resolve(__dirname,'..'),windowsHide:true});
  const exit=once(server,'exit');server.stderr.pipe(process.stderr);let browser,base;
  try{
    [base]=await Promise.race([once(createInterface({input:server.stdout}),'line'),exit]);
    browser=await chromium.launch({channel:process.platform==='win32'?'msedge':undefined});
    const p=await browser.newPage({viewport:{width:1440,height:960}}),errors=[],traffic=[];
    p.setDefaultTimeout(5000);p.on('pageerror',e=>errors.push(e.message));
    p.on('request',r=>{if(r.method()!=='GET'||new URL(r.url()).origin!==base)traffic.push(r.url());});
    await p.goto(base+'/?example=1&mechanism=1#desktop');await p.waitForSelector('#ivExampleCase');
    assert.equal(await p.locator('[data-iv-tab=mechanism]').count(),1,'missing method-alignment tab');
    await p.waitForSelector('#mcPair');assert.equal(await p.inputValue('#ivExampleCase'),'bilingual');
    assert.match(await p.innerText('#ivMechanism'),/做法可能相近/);assert.equal(await p.locator('#mcPair option').count(),3);
    for(const width of [320,390,768,1024,1440]){
      await p.setViewportSize({width,height:960});
      assert.ok(await p.evaluate(()=>[document.documentElement,...document.querySelectorAll('#modal,#reviewPanel,.iv-content,#ivMechanism,.mc-sources,.mc-quote,.mc-nav,.mc-votes')].every(n=>n.scrollWidth<=n.clientWidth+1)),`overflow ${width}`);
      if([390,1440].includes(width))await p.screenshot({path:join(out,`bilingual-${width}.png`)});
    }
    for(const [i,ref] of ['P01','P02'].entries()){
      const b=p.locator('.mc-sources [data-proof]').nth(i),word=await p.locator('.mc-sources mark').nth(i).innerText();
      await b.click();assert.match(await p.innerText('#ivContext'),new RegExp(ref+' · 正文第'));
      assert.equal(await p.innerText('#ivContext mark'),word);await p.click('#ivBack');
      assert.ok(await b.evaluate(n=>n===document.activeElement));
    }
    await p.click('[data-vote=comparable]');
    await p.click('#ivSettings');await p.fill('#ivMetric','runtime ms');await p.click('#ivApply');
    assert.equal(await p.getAttribute('[data-vote=comparable]','aria-pressed'),'true','a metric edit should not clear the vote');
    await p.selectOption('#mcPair','1');
    assert.equal(await p.getAttribute('[data-vote=pending]','aria-pressed'),'true');
    assert.match(await p.innerText('#ivMechanism'),/触发条件：/);await p.click('[data-vote=different]');
    await p.screenshot({path:join(out,'trigger-1440.png')});
    await p.click('[data-iv-tab=trial]');await p.click('[data-iv-tab=mechanism]');assert.equal(await p.inputValue('#mcPair'),'1');
    await p.click('#mcCautions summary');await p.click('#mcCautions [data-proof]');assert.match(await p.innerText('#ivContext'),/P03/);await p.click('#ivBack');
    const download=p.waitForEvent('download');await p.click('#ivExport');const md=readFileSync(await (await download).path(),'utf8');
    for(const word of ['人工：可比对','人工：有区别','人工：待复核','未执行','合成示例','疑似否定','不能作为查新证据'])assert.ok(md.includes(word),word);
    assert.doesNotMatch(md,/https?:\/\//);await p.click('[data-vote=pending]');
    await p.click('#ivSettings');await p.selectOption('#ivBase','P01');await p.click('#ivApply');
    assert.equal(await p.getAttribute('[data-vote=pending]','aria-pressed'),'true','base change invalidates prior votes');
    await p.selectOption('#ivExampleCase','split');await p.selectOption('#ivExampleCase','bilingual');
    assert.equal(await p.getAttribute('[data-vote=pending]','aria-pressed'),'true');
    assert.deepEqual(await (await p.request.get(base+'/api/jobs')).json(),[]);
    assert.deepEqual(traffic,[]);assert.deepEqual(errors,[]);
    console.log('PASS: bilingual sample, 3 pairs, exact context and focus, distinct votes, switch and reset, Markdown, five widths, zero jobs, no POST or offsite requests.');
  }finally{
    if(browser)await browser.close();
    if(base){await fetch(base+'/api/exit',{method:'POST',headers:{Origin:base,'Content-Type':'application/json'},body:'{}'});await exit;}
    else if(server.exitCode===null)server.kill();
  }
}
run().catch(e=>{console.error(e);process.exitCode=1;});

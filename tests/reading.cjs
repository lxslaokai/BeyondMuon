// Real desktop loopback service and PDF worker. Replace paid/network providers only.
const assert=require('node:assert/strict');
const {spawn,execFileSync}=require('node:child_process');
const {once}=require('node:events');
const {createInterface}=require('node:readline');
const {resolve,join}=require('node:path');
const {readFileSync,mkdirSync}=require('node:fs');
const {chromium}=require('playwright');
const root=resolve(__dirname,'..'), out=resolve(process.argv[2]||'runs/reading');mkdirSync(out,{recursive:true});
const python=process.env.PYTHON||'python';
const fixture=`
import os,tempfile
from agent import reading,web
def reply(model, payload, question):
    if question: return {'text':'合成回答：复查固定预算。','refs':['2.1']}
    return {k:{'text':v,'refs':['1.1','2.1']} for k,v in zip(reading.SECTIONS,['区分预算分配和修复后的选侧。','不同语料不可直接横比。','待检验：固定单侧更稳定。','控制预算并比较误差。'])}
reading.completion=reply
reading.search=lambda query:[dict(title='Test <img src=x>',doi='10.1234/test',year='2025',venue='Journal',parts=[])]
with tempfile.TemporaryDirectory() as temp:
    os.environ['LOCALAPPDATA']=temp
    web.main()
`;
async function test(){
  const server=spawn(python,['-u','-c',fixture,'--no-browser','--port','0'],{cwd:root,windowsHide:true,
    env:{...process.env,PYTHONUTF8:'1',SCOUT_ENDPOINT:'http://localhost:9900/test',SCOUT_KEY:'',DEEPSEEK_API_KEY:'',SCOUT_MODEL:'mock'}});
  const exit=once(server,'exit');server.stderr.pipe(process.stderr);
  let browser,base;
  try{
    const [line]=await Promise.race([once(createInterface({input:server.stdout}),'line'),exit]);
    base=String(line).match(/http:\/\/127\.0\.0\.1:\d+/)[0];
    browser=await chromium.launch({channel:process.platform==='win32'?'msedge':undefined});
    const p=await browser.newPage({viewport:{width:1440,height:900}}),errors=[],paid=[];
    p.setDefaultTimeout(5000);p.on('pageerror',e=>errors.push(e.message));
    p.on('request',r=>{if(/\/reading\/(report|ask)$/.test(r.url()))paid.push(r.url());});
    const shot=name=>p.screenshot({path:join(out,name+'.png')});
    await p.goto(base+'/#deep');await p.waitForSelector('#deepQuery');
    await p.click('#deepExample');await p.waitForSelector('#ref2');await shot('desk-example');
    assert.deepEqual(paid,[]);await p.click('#settings');await p.check('#enable');await p.click('#save');
    await p.click('#deepRun');await p.waitForSelector('#deepConfirm');await p.click('#close');assert.deepEqual(paid,[]);
    await p.click('#deepRun');await p.click('#deepConfirm');await p.waitForSelector('#followQuestion');
    await p.locator('[data-cite="2.1"]').first().click();await p.waitForSelector('#part2-1.is-focused');
    await p.fill('#followQuestion','如何核对预算？');await p.click('#askRun');await p.click('#deepConfirm');
    await p.getByText('合成回答：复查固定预算。',{exact:true}).waitFor();assert.equal(paid.length,2);
    const wait=p.waitForEvent('download');await p.click('#deepExport');const file=await wait;
    const md=readFileSync(await file.path(),'utf8');assert.match(md,/如何核对预算？/);assert.match(md,/\[2\.1\]/);
    await shot('desk-report');
    for(const width of [1366,1100,1024,800,390,320]){
      await p.setViewportSize({width,height:760});
      assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'overflow at '+width);
    }
    console.log('PASS: confirmed model only, report, source focus, follow-up, Markdown, six widths');
    await p.setViewportSize({width:1366,height:800});await p.click('#deepNew');
    const buffer=execFileSync(python,['-c','from tests.test_reading import sample_pdf; import sys; sys.stdout.buffer.write(sample_pdf())'],{cwd:root});
    await p.setInputFiles('#deepFile',{name:'private.pdf',mimeType:'application/pdf',buffer});
    await p.getByText('Evidence from a local document.',{exact:true}).first().waitFor();
    assert.equal(paid.length,2);await p.click('#demo');await p.waitForSelector('#toIdeas');await p.click('#deep');
    await p.waitForSelector('#ref1');await p.fill('#deepQuery','paper');await p.click('#deepSearch');
    await p.getByText('Test <img src=x>',{exact:true}).first().waitFor();
    assert.equal(await p.locator('#reading img').count(),0);assert.ok(await p.isDisabled('#deepRun'));
    await p.click('#deepHistory');await p.locator('[data-deep-record]').filter({hasText:'AdamS'}).first().click();
    await p.waitForSelector('#followQuestion');assert.deepEqual(errors,[]);
    console.log('PASS: real PDF, no silent model request, legacy navigation, metadata fallback and session history');
  }finally{await browser?.close();if(base){await fetch(base+'/api/exit',{method:'POST',headers:{Origin:base,'Content-Type':'application/json'},body:'{}'});await exit;}else server.kill();}
}
test().catch(e=>{console.error(e);process.exitCode=1;});

// Isolated loopback browser tests. No external searches, USB device or installed app required.
const assert=require('node:assert/strict');
const {spawn}=require('node:child_process');
const {once}=require('node:events');
const {createInterface}=require('node:readline');
const path=require('node:path');
const {chromium}=require('playwright');

const python=`
import os, tempfile
from agent import web, sources
sources.search=lambda *a: []
with tempfile.TemporaryDirectory() as profile:
    os.environ['LOCALAPPDATA']=profile
    web.main()
`;
async function verify(companion){
  // A normal temporary profile is required for Chromium's installability check.
  const context=await chromium.launchPersistentContext('',{
    channel:process.env.UI_BROWSER||(process.platform==='win32'?'msedge':undefined),
    viewport:{width:390,height:844},isMobile:true,hasTouch:true
  });
  const proc=spawn(process.env.PYTHON||'python',['-u','-c',python,'--no-browser','--port','0',...(companion?['--companion']:[])],{
    cwd:path.resolve(__dirname,'..'),windowsHide:true,stdio:['ignore','pipe','inherit'],
    env:{...process.env,PYTHONUTF8:'1',SCOUT_KEY:'',DEEPSEEK_API_KEY:'',SCOUT_MODEL:'',SCOUT_ENDPOINT:''}
  });
  const exit=once(proc,'exit');
  try{
    const [line]=await Promise.race([once(createInterface({input:proc.stdout}),'line'),exit]);
    const base=String(line).match(/http:\/\/127\.0\.0\.1:\d+/)?.[0];
    assert.ok(base);
    const page=await context.newPage(),errors=[],requests=[];
    page.setDefaultTimeout(7000);
    page.on('pageerror',e=>errors.push(e.message));
    page.on('request',r=>requests.push(new URL(r.url()).pathname));
    await page.goto(base);
    const dock=page.getByRole('navigation',{name:'移动导航'});
    const tap=name=>dock.getByRole('button',{name,exact:true}).tap();
    await dock.waitFor();
    const manifest=await page.request.get(base+'/manifest.webmanifest');
    assert.equal(manifest.status(),200,'missing installation manifest');
    assert.match(manifest.headers()['content-type'],/application\/manifest\+json/);
    const app=await manifest.json();
    assert.equal(app.display,'standalone');
    assert.equal(app.start_url,'/#home');
    assert.deepEqual(await page.evaluate(async()=>{
      const manifest=await (await fetch(document.querySelector('link[rel=manifest]').href)).json();
      return Promise.all(manifest.icons.map(async icon=>{
        const image=new Image();image.src=icon.src;await image.decode();
        return `${image.naturalWidth}x${image.naturalHeight}`;
      }));
    }),['192x192','512x512']);
    await page.waitForFunction(()=>navigator.serviceWorker.controller!==null);
    const session=await context.newCDPSession(page);
    const {installabilityErrors}=await session.send('Page.getInstallabilityErrors');
    assert.deepEqual(installabilityErrors,[]);
    await tap('我的');
    assert.match(await page.innerText('#mobileView'),/BeyondMuon V10\.2/);
    await page.getByText('离线资料已就绪',{exact:true}).waitFor();
    assert.equal(await page.locator('[data-action=settings]').count(),companion?0:1);
    await tap('AI 研究');
    assert.equal(await page.isDisabled('#analysisMode'),companion);
    await page.fill('#topic','private test not in cache');
    await page.tap('#run');
    await page.waitForSelector('#download');
    await page.evaluate(async()=>{
      for(const url of [document.querySelector('#download').href,'/api/jobs','/api/topics/list','/sample.json?private=1'])await fetch(url);
    });
    if(companion)assert.ok(!requests.includes('/api/settings'));
    const cached=await page.evaluate(async()=>{
      const keys=await caches.keys();
      return Promise.all((await (await caches.open(keys[0])).keys()).map(async req=>{
        const res=await caches.match(req);
        return {path:req.url.slice(location.origin.length),private:(await res.text()).includes('private test not in cache')};
      }));
    });
    assert.deepEqual(cached.map(r=>r.path).sort(),['/','/style.css','/mobile.css','/icons.js','/app.js','/mobile.js',
      '/evidence.js','/lens.js','/lens-ui.js','/desk.js','/reading.css','/topics.js','/review.mjs','/review-ui.mjs',
      '/innovation.mjs','/innovation-ui.mjs','/batch.mjs','/batch-ui.mjs','/mechanism.mjs','/mechanism-ui.mjs',
      '/manifest.webmanifest','/icon-192.png','/icon-512.png','/sample.json','/v5.json'].sort());
    assert.ok(!cached.some(c=>c.private));
    await context.setOffline(true);
    await page.reload();
    await page.getByText('离线阅读',{exact:true}).waitFor();
    assert.equal(await page.locator('#download').count(),0);
    assert.ok(!await page.locator('body').innerText().then(s=>s.includes('private test not in cache')));
    await tap('文献库');
    assert.equal(await page.locator('#catalog .item').count(),2);
    await tap('实验室');
    assert.match(await page.innerText('#mobileView'),/示例方案对照/);
    await tap('首页');
    await page.tap('[data-action=ideas]');
    await page.waitForFunction(()=>document.querySelector('#content')?.innerText.includes('公开演示思路'));
    assert.equal(await page.locator('#content article.item').count(),2);
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),true);
    await tap('AI 研究');
    assert.ok(!await page.isVisible('#run')||await page.isDisabled('#run'));
    await context.setOffline(false);
    await page.tap('#reconnect');
    await page.waitForFunction(()=>document.querySelector('#notice').hidden&&['手机专用','本机已连接'].includes(document.querySelector('#connection').textContent));
    assert.equal((await (await page.request.get(base+'/api/jobs')).json()).length,1);
    if(companion){
      assert.ok(!requests.includes('/api/settings'));
      assert.equal((await (await page.request.get(base+'/api/jobs')).json()).length,1);
    }
    assert.deepEqual(errors,[]);
    console.log('PASS:',companion?'USB companion':'desktop','manifest, PNGs, installability, exact cache, offline cold start, retry');
  }finally{
    await context.close();
    if(proc.exitCode===null)proc.kill();
    await exit;
  }
}
(async()=>{
  for(const mode of [false,true])await verify(mode);
})().catch(err=>{console.error(err);process.exitCode=1;});

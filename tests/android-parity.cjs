const {chromium}=require('playwright');
const {resolve,join}=require('node:path');
const {readFileSync,mkdirSync,mkdtempSync}=require('node:fs');
const {tmpdir}=require('node:os');
const assert=require('node:assert/strict');

const base='https://appassets.androidplatform.net/index.html';
const html=readFileSync(resolve(process.argv[2]),'utf8');
const out=resolve(process.argv[3]||'runs/android-parity');
mkdirSync(out,{recursive:true});

let context,page;
const errors=[],traffic=[];
const tap=selector=>page.tap(selector);
const fits=()=>page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1);

async function boot(){
  context=await chromium.launchPersistentContext(mkdtempSync(join(tmpdir(),'beyondmuon-parity-')),{
    channel:process.env.UI_BROWSER||(process.platform==='win32'?'msedge':undefined),
    viewport:{width:390,height:700},isMobile:true,hasTouch:true,colorScheme:'dark',offline:true
  });
  await context.route('**/*',route=>{
    if(route.request().url().split('#')[0]===base&&route.request().isNavigationRequest())
      return route.fulfill({status:200,contentType:'text/html; charset=utf-8',body:html});
    traffic.push(route.request().url());
    return route.abort();
  });
  page=context.pages()[0];
  page.setDefaultTimeout(4500);
  page.on('pageerror',error=>errors.push(error.message));
  await page.goto(base);
  await page.locator('#dock').waitFor();
  await tap('#localNew');
  await page.locator('#localQuery').waitFor();
}

async function main(){
  await boot();
  await tap('#androidMechanismOpen');
  await page.locator('#androidMechanism').waitFor();
  await page.fill('#androidMechanismLeft',
    'P01 正文第 1 段：当大小超过阈值时，对更新矩阵执行分块压缩，然后归一化。');
  await page.fill('#androidMechanismRight',
    'P02 权利要求 1：当大小低于阈值时，对权重矩阵执行分块压缩，然后归一化。');
  await tap('#androidMechanismRun');
  assert.match(await page.innerText('#androidMechanism'),/对象/);
  assert.match(await page.innerText('#androidMechanism'),/触发条件/);
  assert.match(await page.innerText('#androidMechanism'),/执行顺序/);
  assert.equal(await page.locator('.android-mechanism-pair').count(),1);
  await tap('[data-android-vote=different]');
  assert.equal(await page.getAttribute('[data-android-vote=different]','aria-pressed'),'true');
  await tap('#androidMechanismExport');
  assert.match(await page.inputValue('#localCopy'),/判别实验（未执行）/);
  assert.match(await page.inputValue('#localCopy'),/大小超过阈值/);
  assert.match(await page.inputValue('#localCopy'),/大小低于阈值/);
  await tap('#close');
  for(const width of [320,390,768,1024,1440]){
    await page.setViewportSize({width,height:700});
    await tap('#androidMechanismOpen');
    await page.locator('#androidMechanism').waitFor();
    assert.ok(await fits(),`horizontal overflow at ${width}`);
    await tap('#close');
  }
  assert.deepEqual(traffic,[]);
  assert.deepEqual(errors,[]);
  console.log('PASS: Android mechanism comparison, votes, Markdown export, five widths and offline boundary');
}

main().catch(error=>{console.error(error);process.exitCode=1;}).finally(()=>context?.close());

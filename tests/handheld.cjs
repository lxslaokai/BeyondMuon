// Runs on the isolated companion from pwa.cjs. No real device or Android IME.
const assert=require('node:assert/strict');

module.exports=async function handheld(page){
  const failures=[];
  const tap=name=>page.tap(`[data-page=${name}]`);
  const frame=()=>page.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(()=>done()))));
  const verify=(ok,msg)=>{if(!ok)failures.push(msg);};
  await page.emulateMedia({colorScheme:'dark'});
  for(const width of [320,360,390,412,432]){
    const height=Math.round(width*2.2);
    await page.setViewportSize({width,height});
    for(const route of ['home','study','library','lab','account']){
      await tap(route);
      await frame();
      if(route==='home'){
        await page.tap('[data-action=replay]');
        await page.waitForSelector('#toIdeas');
        for(const id of ['#run','#download']){
          const box=await page.locator(id).boundingBox();
          verify(box.height>=44&&box.width>=44,`${id} at ${width}: ${box.width}x${box.height}`);
        }
        assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
        await tap('home');
      }
      if(route==='study'){
        const mode=page.locator('#analysisMode');
        verify(await mode.evaluate(el=>getComputedStyle(el).opacity==='1'&&el.querySelectorAll('svg').length<=1),
          `rules-only mode looks like an unavailable menu at ${width}`);
      }
      const info=await page.evaluate(()=>({
        fits:document.documentElement.scrollWidth<=innerWidth+1,
        nav:[...document.querySelectorAll('#dock button')].every(b=>{
          const r=b.getBoundingClientRect();
          return r.width>=44&&r.height>=44&&r.left>=0&&r.right<=innerWidth+1&&r.bottom<=innerHeight+1;
        }),
        dark:getComputedStyle(document.body).colorScheme==='dark',
      }));
      assert.ok(info.fits&&info.nav,`${route} ${width} overflow/navigation`);
      if(width===390)verify(info.dark,`${route}: dark mode missing`);
    }
    await page.setViewportSize({width:height,height:width});
    await frame();
    const rail=await page.locator('#dock').boundingBox();
    verify(rail.width<=110&&rail.height>=width-1,`landscape ${height}x${width}: nav ${rail.width}x${rail.height}`);
    for(const route of ['library','lab','home','study']){
      await tap(route);
      assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),true);
    }
  }
  await page.fill('#topic','test draft');
  await page.setViewportSize({width:390,height:858});
  await frame();
  assert.equal(await page.inputValue('#topic'),'test draft');
  // Shrink only the visual viewport, then dismiss the simulated IME.
  await page.evaluate(()=>{
    Object.defineProperty(visualViewport,'height',{configurable:true,value:155});
    visualViewport.dispatchEvent(new Event('resize'));
  });
  await frame();
  verify(!await page.isVisible('#dock'),'bottom dock still present while typing');
  const field=await page.locator('#topic').boundingBox();
  verify(field.y>=0&&field.y+field.height<=155,`focused field outside 155px: ${field.y+field.height}`);
  await page.evaluate(()=>{
    delete visualViewport.height;
    visualViewport.dispatchEvent(new Event('resize'));
  });
  await frame();
  assert.ok(await page.isVisible('#dock'));
  await tap('account');
  verify(await page.isVisible('#deviceCheck'),'device check missing');
  assert.deepEqual(failures,[]);
  const text=()=>page.innerText('#deviceCheck');
  await page.waitForFunction(()=>document.querySelector('#deviceCheck').textContent.includes('手机专用'));
  assert.match(await text(),/390 × 858/);
  assert.match(await text(),/竖屏/);
  assert.match(await text(),/深色/);
  assert.match(await text(),/浏览器/);
  await page.setViewportSize({width:858,height:390});
  await page.emulateMedia({colorScheme:'light'});
  await frame();
  assert.match(await text(),/858 × 390/);
  assert.match(await text(),/横屏/);
  assert.match(await text(),/浅色/);
  await page.getByText('离线资料已就绪',{exact:true}).waitFor();
  await page.context().setOffline(true);
  await page.tap('[data-action=check]');
  await page.waitForSelector('#notice');
  await page.waitForFunction(()=>document.querySelector('#deviceCheck').textContent.includes('未连接'));
  await page.context().setOffline(false);
  await page.tap('[data-action=check]');
  await page.waitForFunction(()=>document.querySelector('#deviceCheck').textContent.includes('可重新连接'));
  assert.equal(await page.isVisible('#notice'),true);
  await page.tap('#reconnect');
  await page.getByText('离线资料已就绪',{exact:true}).waitFor();
  await page.evaluate(async()=>{
    const name=(await caches.keys()).find(k=>k.startsWith('beyondmuon-public-'));
    await (await caches.open(name)).delete('/icons.js');
  });
  await page.tap('[data-action=check]');
  await page.getByText('离线资料不可用',{exact:true}).waitFor();
  console.log('PASS: 5 portrait widths, landscape, rotation, theme, simulated viewport, draft, service recheck and incomplete offline cache');
};

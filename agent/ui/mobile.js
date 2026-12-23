'use strict';
// Keep the study DOM mounted while other views are visible: polling and drafts survive.
(() => {
  const dock=$('#dock'), view=$('#mobileView');
  const narrow=matchMedia('(max-width:700px), (pointer:coarse) and (orientation:landscape) and (max-height:520px)');
  const dark=matchMedia('(prefers-color-scheme:dark)'), standalone=matchMedia('(display-mode:standalone)');
  const isApp=()=>standalone.matches||navigator.standalone;
  const routes=['home','study','library','lab','account','replay','desktop'];
  const pct=n=>(n*100).toFixed(2)+'%';
  const row=(action,icon,title,detail='')=>`<button class="m-row" data-action="${action}">${ico(icon)}
    <span><b>${esc(title)}</b>${detail?`<small>${esc(detail)}</small>`:''}</span>${ico('ChevronRight')}</button>`;
  const section=(title,body)=>`<section class="m-block"><h2>${title}</h2>${body}</section>`;
  let current='desktop', sample, lab, jobs=[], revision=0;
  let localStudy;
  let promptEvent, offlineStatus='正在准备离线资料';
  let baselineWidth=innerWidth, baselineHeight=innerHeight, frame;
  function measure(){
    const body=document.body, viewport=window.visualViewport;
    const top=viewport?.offsetTop||0, height=Math.round(viewport?.height||innerHeight);
    const field=document.activeElement;
    const editing=current!=='desktop'&&field?.matches('textarea,input:not([type=checkbox],[type=range])');
    if(!editing||innerWidth!==baselineWidth){
      baselineWidth=innerWidth;baselineHeight=innerHeight;
    }
    // Only react to significant height loss with an editable focus. Never counteract pinch zoom.
    const typing=editing&&Math.abs((viewport?.scale||1)-1)<.05&&Math.max(baselineHeight,innerHeight)-height>100;
    body.classList.toggle('typing',!!typing);
    if(typing){
      body.style.setProperty('--visible',height+'px');
      body.style.setProperty('--visible-top',top+'px');
      body.style.setProperty('--covered',Math.max(0,innerHeight-height)+'px');
      const rect=field.getBoundingClientRect(), modal=field.closest('dialog');
      const low=top+(modal?$('.modalhead').offsetHeight:0)+12, high=top+height-12;
      const dy=rect.bottom>high?rect.bottom-high:rect.top<low?rect.top-low:0;
      if(dy)(modal||window).scrollBy(0,dy);
    }
    const mode=$('#checkMode');
    if(mode){
      mode.textContent=[localStudy?'安卓研究台':portable?'随身阅读版':isApp()?'独立窗口':'浏览器',dark.matches?'深色':'浅色'].join(' · ');
      $('#checkSize').textContent=`${innerWidth} × ${innerHeight} · ${innerWidth>innerHeight?'横屏':'竖屏'}`;
      $('#checkHeight').textContent=height+' px'+(viewport?'':'（估算）');
    }
    $('meta[name=theme-color]').content=dark.matches&&current!=='desktop'?'#111617':'#066f62';
  }
  function scheduleMeasure(){
    cancelAnimationFrame(frame);
    frame=requestAnimationFrame(measure);
  }
  for(const target of [window,window.visualViewport])target?.addEventListener('resize',scheduleMeasure);
  for(const event of ['focusin','focusout'])document.addEventListener(event,scheduleMeasure);
  for(const media of [dark,standalone])media.addEventListener?.('change',scheduleMeasure);
  function updateInstall(){
    const el=$('#installInfo');
    if(!el)return;
    el.innerHTML=`<div id="installStatus">${ico('Database')}<span>${offlineStatus}</span></div>`+
      (isApp()?'<p class="tiny">正在独立窗口运行</p>':promptEvent?row('install','ArrowDownToLine','安装应用'):
        '<p class="tiny">当前浏览器未提供应用内安装入口</p>');
  }
  window.addEventListener('beforeinstallprompt',event=>{
    event.preventDefault();promptEvent=event;updateInstall();
  });
  window.addEventListener('appinstalled',()=>{promptEvent=null;updateInstall();});
  let cacheCheck=0;
  async function prepareOffline(register=false){
    const id=++cacheCheck;
    let timer,channel;
    try{
      if(!window.isSecureContext||!navigator.serviceWorker)throw Error();
      if(register&&!state.offline)await navigator.serviceWorker.register('/sw.js');
      const timeout=new Promise(resolve=>{timer=setTimeout(()=>resolve(null),5000);});
      const ready=await Promise.race([navigator.serviceWorker.ready,timeout]);
      if(!ready?.active)throw Error();
      channel=new MessageChannel();
      const result=new Promise(resolve=>{channel.port1.onmessage=e=>resolve(e.data===true);});
      ready.active.postMessage('check-public-cache',[channel.port2]);
      if(!await Promise.race([result,timeout]))throw Error();
      if(id===cacheCheck)offlineStatus='离线资料已就绪';
    }catch{if(id===cacheCheck)offlineStatus='离线资料不可用';}
    finally{clearTimeout(timer);channel?.port1.close();}
    if(id===cacheCheck)updateInstall();
  }
  function deviceCheck(){
    return `<section class="m-block" id="deviceCheck"><div class="m-head"><h2>设备自检</h2>
      ${portable?'':`<button class="link" data-action="check" title="重新检查服务与离线资料">${ico('RotateCcw')}重新检测</button>`}</div>
      <dl><dt>研究服务</dt><dd id="checkService" role="status">${localStudy?'本机规则 · 不联网':portable?'单文件 · 不联网':state.offline?'未连接':'检测中'}</dd>
      <dt>显示方式</dt><dd id="checkMode"></dd>
      <dt>页面尺寸</dt><dd id="checkSize"></dd>
      <dt>可见高度</dt><dd id="checkHeight"></dd></dl></section>`;
  }
  async function checkService(){
    const btn=$('[data-action=check]'), output=$('#checkService');
    if(!btn||btn.disabled)return;
    btn.disabled=true;
    output.textContent='检测中';
    const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),3500);
    try{
      const res=await fetch('/api/health',{cache:'no-store',redirect:'error',signal:controller.signal});
      const health=await res.json();
      if(!res.ok||health.app!=='BeyondMuon'||typeof health.companion!=='boolean'||
        (state.companion!==undefined&&state.companion!==health.companion))throw Error();
      output.textContent=state.offline?'可重新连接':health.companion?'手机专用 · 已连接':'桌面服务 · 已连接';
    }catch{
      output.textContent='未连接';
      if(output.isConnected&&!state.offline)disconnected();
    }finally{clearTimeout(timer);btn.disabled=false;}
  }

  function home(){
    const recent=jobs.slice(0,3).map((j,i)=>row('job-'+i,'FileText',j.topic,`${statuses[j.status]} · ${stamp(j.created)}`)).join('');
    view.innerHTML=`<div class="row m-title"><h1>研究工作台</h1><button class="primary" data-action="${state.offline?'library':'new'}">${state.offline?ico('BookOpen')+'查阅文献':ico('NotebookPen')+(state.active?'查看进度':'新建研究')}</button></div>
      ${state.offline?'<h2>课程资料</h2>':`<div class="m-head"><h2>最近研究</h2><button class="link" data-action="history">任务历史 ${ico('ChevronRight')}</button></div>
      ${recent||'<p class="tiny m-empty">本次服务暂无联网任务</p>'}`}
      ${row('replay','Layers3','公开演示回放','固定示例 · '+sample.papers.length+' 条来源线索')}
      <section class="m-block"><div class="m-head"><h2>实验速览</h2><button class="link" data-action="lab">实验室 ${ico('ChevronRight')}</button></div>
      <p class="tiny">公开演示数据 · 只用于展示对照界面</p>
      <div class="m-values"><div><b>${pct(lab.primary.candidate.gain)}</b>示例改进值</div><div><b>${lab.better}<small> / ${lab.total}</small></b>示例通过项</div></div>
      <div class="m-meter" aria-hidden="true"><i style="width:${lab.total?lab.better/lab.total*100:0}%"></i></div>
      <p class="tiny">${lab.seeds.length} 个演示条目 · 不能替代真实实验</p></section>
      <section class="m-block m-resources"><h2>研究资料</h2>
        ${row('library','LibraryBig','课程文献库',sample.papers.length+' 条题录 · '+sample.failures+' 次查询失败')}
        ${row('ideas','Lightbulb','创新与查新',sample.comparisons.length+' 组技术对照')}</section>`;
  }
  function library(useLive=state.data?.mode==='live'){
    const live=state.data?.mode==='live'?state.data:null;
    const data=live&&useLive?live:sample;
    view.innerHTML=`<h1 class="m-title">文献库</h1>${live?`<div class="seg m-seg" aria-label="题录范围" role="group">
      <button data-action="current" aria-pressed="${!!useLive}" class="${useLive?'on':''}">当前研究</button>
      <button data-action="course" aria-pressed="${!useLive}" class="${useLive?'':'on'}">课程题录</button></div>`:''}
      <p class="m-sub tiny">${data===sample?'公开演示题录 · 固定回放':esc(data.topic)}</p><div id="catalog"></div>`;
    paperList(data,'',$('#catalog'));
  }
  function laboratory(key='active'){
    const triggered=key==='active', m=lab.methods;
    const series=[['Baseline','基线'],['Candidate','候选'],['Adaptive','自适应']];
    const base=m.Baseline[key], gain=1-m.Candidate[key]/base;
    const max=Math.max(...series.map(([id])=>m[id][key]));
    const bars=series.map(([id,name])=>`<div class="m-bar${id==='Candidate'?' best':''}"><span>${name}</span><div><i style="width:${100*m[id][key]/max}%"></i></div><b>${m[id][key].toFixed(8)}</b></div>`).join('');
    view.innerHTML=`<h1 class="m-title">实验室</h1><h2>公开演示对照</h2>
      <p class="tiny m-sub">固定演示数据 · ${lab.seeds.length} 个条目 · 不代表训练结论</p>
      <div class="seg m-seg" role="group" aria-label="方向范围">${[['active','触发修复'],['error','全部方向']].map(([k,t])=>`<button data-measure="${k}" aria-pressed="${k===key}" class="${k===key?'on':''}">${t}</button>`).join('')}</div>
      <div class="m-kpi" role="status"><b>${pct(gain)}</b><span>候选相对基线的演示差值</span></div>
      <p class="tiny">${triggered?lab.total:lab.total} 个演示条目 · 仅用于界面检查</p>
      <div class="m-plot">${bars}</div>
      <p class="tiny">${lab.better} / ${lab.total} 个演示条目被标为通过。演示值不是实测损失或速度。</p>
      ${section('演示状态'+(lab.primary.passes?'通过':'未用于结论'),`<p>该页面只验证展示、筛选和响应式布局，不载入内部实验记录。</p>`)}
      ${section('示例方案对照',`<div class="m-scroll"><table><thead><tr><th>方案</th><th>示例验证值</th><th>示例测试值</th><th>示例耗时</th></tr></thead><tbody>${Object.entries(m).map(([name,x])=>`<tr class="${name==='Candidate'?'win':''}"><td>${esc(name)}</td><td>${x.val.toFixed(5)}</td><td>${x.test.toFixed(5)}</td><td>${x.ms.toFixed(3)}</td></tr>`).join('')}</tbody></table></div>
      <p class="tiny">CPU 单线程 · 损失单位 bit/byte · 耗时为中位数</p>`)}
      ${row('replay','ChartColumn','查看公开演示回放')}`;
  }
  function account(){
    if(portable){
      view.innerHTML=`<h1 class="m-title">我的</h1><h2>BeyondMuon V6.1.1 · 随身阅读版</h2>
        ${row('library','BookOpen','课程文献库')}${row('lab','FlaskConical','实验室')}${row('ideas','Lightbulb','创新与查新')}${deviceCheck()}`;
      return;
    }
    view.innerHTML=`<h1 class="m-title">我的</h1>${state.offline?'':`<h2>研究记录</h2>
      ${row('history','History','任务历史','本次服务 · 最近 12 项')}
      ${state.companion?'<p class="tiny m-sub">手机专用服务 · 仅使用本地规则</p>':row('settings','Settings2','模型设置',state.model.enabled?state.model.name:'本地规则 · 未启用模型')}`}
      ${deviceCheck()}
      ${section('应用与离线资料','<div id="installInfo"></div>')}
      ${row('desktop','Monitor','桌面视图')}<p class="tiny m-sub">BeyondMuon V6.1.1 · 任务仅在本次服务期间保留</p>`;
    updateInstall();
    if(!state.offline)checkService();
  }
  function navigate(route,push=true){
    if(route==='deep'&&!routes.includes('deep'))route='desktop';
    if(localStudy&&route==='desktop')route='home';
    current=route;
    const version=++revision;
    const deep=route==='deep',mobile=route!=='desktop'&&!deep, study=(route==='study'&&!state.offline)||route==='replay';
    $('#reading').hidden=!deep;
    $('#deep').setAttribute('aria-pressed',deep);
    for(const name of ['demo','live'])$('#'+name).setAttribute('aria-pressed',!deep&&state.mode===name);
    if(push&&location.hash!=='#'+route)history.pushState(null,'','#'+route);
    document.body.classList.toggle('handheld',mobile);
    $('#mobileTop').hidden=dock.hidden=!mobile;
    $('header').hidden=mobile;
    view.hidden=!mobile||study;
    $('main').hidden=deep||mobile&&!study;
    dock.querySelectorAll('button').forEach(btn=>{
      if(btn.dataset.page===(route==='replay'?'home':route))btn.setAttribute('aria-current','page');
      else btn.removeAttribute('aria-current');
    });
    view.replaceChildren();
    if(localStudy&&['home','study','account'].includes(route))localStudy.show(route);
    else if(route==='home'){
      home();
      if(!state.offline)api('/api/jobs').then(rows=>{if(version===revision){jobs=rows;home();}}).catch(()=>{});
    }else if(route==='lab')laboratory();
    else if(route==='library')library();
    else if(route==='account')account();
    else if(route==='study'&&state.offline){
      view.innerHTML=`<h1 class="m-title">AI 研究</h1><p class="tiny">新任务需要连接研究服务。</p>${row('ideas','Lightbulb','查阅课程创新与查新')}${row('library','BookOpen','课程文献库')}`;
    }
    else if(route==='study'&&state.mode!=='live')fresh()?.catch(error);
    else if(route==='replay'&&(state.mode!=='demo'||!state.data))loadDemo().catch(error);
    window.scrollTo(0,0);
    scheduleMeasure();
  }
  function fromLocation(){
    const hash=location.hash.slice(1);
    navigate(routes.includes(hash)?hash:narrow.matches||state.companion||state.offline?'home':'desktop',false);
  }
  async function start(){
    await ready;
    [sample,lab]=await Promise.all([state.data?.mode==='demo'?state.data:api('/sample.json'),api('/v5.json')]);
    $('#connection').textContent=state.offline?'离线阅读':state.companion?'手机专用':'本机已连接';
    if(portable&&typeof createLocalStudy==='function'){
      localStudy=createLocalStudy({view,sample,lab,row,navigate,deviceCheck});
      $('#connection').textContent='本机离线';
      $('#desktopOpen').hidden=true;
      dock.querySelector('[data-page=study]').lastChild.textContent='研究';
    }
    if(!portable){
      if(!state.companion&&!state.offline&&typeof createDesk==='function'){
        routes.push('deep');$('#deep').hidden=false;createDesk($('#reading'));
        $('#deep').onclick=()=>navigate('deep');
        for(const name of ['demo','live'])$('#'+name).addEventListener('click',()=>{if(current==='deep')navigate('desktop');},true);
      }
      navigator.serviceWorker?.addEventListener('controllerchange',()=>prepareOffline());
      prepareOffline(true);
    }
    $('#mobileOpen').onclick=()=>navigate('home');
    $('#desktopOpen').onclick=()=>navigate('desktop');
    dock.onclick=e=>{
      const page=e.target.closest('[data-page]')?.dataset.page;
      if(page&&page!==current)navigate(page);
    };
    view.onclick=e=>{
      const btn=e.target.closest('button');
      if(!btn)return;
      if(btn.dataset.measure)return laboratory(btn.dataset.measure);
      const action=btn.dataset.action;
      if(!action)return;
      if(action==='check'){prepareOffline();return checkService();}
      if(action==='install'&&promptEvent){
        const pending=promptEvent;promptEvent=null;
        pending.prompt().catch(()=>{}).finally(updateInstall);
        return;
      }
      if(action.startsWith('job-'))return openJob(jobs[Number(action.slice(4))]);
      if(action==='new'){
        if(state.mode==='live'&&!state.active&&!$('main').classList.contains('draft')){
          $('#topic').value='';fresh();
        }
        return navigate('study');
      }
      if(action==='history'||action==='settings')return $('#'+action).click();
      if(action==='course'||action==='current')return library(action==='current');
      if(action==='ideas'){
        navigate('replay');
        return loadDemo(.01,'ideas').catch(error);
      }
      if(routes.includes(action))navigate(action);
    };
    document.addEventListener('openstudy',()=>{if(current==='deep')navigate('desktop');else if(current!=='desktop')navigate('study');});
    document.addEventListener('disconnected',()=>{
      jobs=[];
      if(current!=='desktop')navigate(current,false);
    });
    window.addEventListener('offline',()=>api('/api/health').catch(()=>{}));
    window.addEventListener('popstate',fromLocation);
    fromLocation();
  }
  start().catch(error);
})();

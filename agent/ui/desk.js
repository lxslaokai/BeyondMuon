'use strict';
// Private research sessions stay in this tab, not the public offline cache.
function createDesk(root){
  let current=null, busy=null, history=[], draft='';
  let library=new URLSearchParams(location.search).get('topics')==='1';
  const trialDemo=new URLSearchParams(location.search).get('trial')==='1';
  const catalog=createTopics((data,idea)=>{
    if(idea)Lens.session(data.papers).draft=idea;
    current=data;history=[data,...history].slice(0,12);draft=data.query;library=false;render();window.scrollTo(0,0);
  });
  document.addEventListener('investigate',e=>{
    library=true;render();
    if(e.detail.onlyPatents)catalog.recheck(e.detail.topic);
    else catalog.set(e.detail);
  });
  const describe={search:'正在检索 Crossref',pdf:'正在本机提取文字',open:'正在核对 Europe PMC 正文',
    example:'正在读取课程记录',report:'正在分析证据',ask:'正在生成回答'};
  function status(message,failed=false){
    const el=$('#deepStatus');el.textContent=message;el.classList.toggle('warn',failed);
    $('#deepCancel').hidden=!busy;
  }
  function sourcesHTML(papers){
    return papers.map((p,i)=>`<article id="ref${i+1}" class="desk-paper"><div class="desk-no">${String(i+1).padStart(2,'0')}</div><div>
      <h3>${esc(p.title)}</h3><div class="ev-caption">${esc([p.venue,p.year].filter(Boolean).join(' · '))}</div>
      <div class="desk-source">${p.doi?external(Evidence.doiUrl(p),p.doi):''}
      ${p.pmcid?external('https://europepmc.org/articles/'+p.pmcid,p.pmcid):p.doi?`<button class="link" data-pmc="${i+1}" title="仅将 DOI 发至 Europe PMC">${ico('Globe2')}查开放正文</button>`:''}</div>
      ${p.textPages?`<button class="link" data-pages="${i}">${ico('Search')}查找本机文本</button>`:''}
      ${!p.doi&&p.url?external(p.url,'打开来源'):''}
      ${Evidence.fragments(p,i,i<2)||'<span class="ev-caption">仅题录 · 无摘要</span>'}</div></article>`).join('');
  }
  function review(papers,report){
    const available=papers.filter(p=>p.parts.length), n=Evidence.refs(papers).length;
    const gaps=papers.length-available.length;
    return `<div class="desk-section"><h2>${ico('ScanSearch')}${report?'研究报告':'证据对照'}</h2>
      <button class="primary" id="deepRun" ${!n?'disabled':''}>${ico('ScrollText')}${report?'重新生成':state.model.enabled?'生成分析':'设置模型'}</button></div>
      ${report?`<button class="link" id="hypothesisSearch">${ico('ScanSearch')}反查研究假设</button>`+Evidence.reportHTML(report,true):`<p class="ev-caption">${available.length} 份有原文片段 · ${n} 段${gaps?` · ${gaps} 份仅题录，不送入模型`:''}</p>`}
      <div id="lens"></div>`;
  }
  function render(){
    const papers=current?.papers||[], report=current?.report;
    root.innerHTML=`<div class="desk-head"><div class="desk-title"><h1>研究工作台 <small>V${esc(state.version)}</small></h1>
      <div class="seg"><button id="toTopics" class="${library?'on':''}">${ico('Compass')}课题查新</button>
      <button id="toReading" class="${library?'':'on'}">${ico('BookOpen')}论文精读</button></div></div><div>
      <button id="caseLibrary">${ico('LibraryBig')}创新档案</button>
      <button id="deepNew" title="新建阅读">${ico('NotebookPen')}新建阅读</button><button id="deepHistory" title="本页最近 12 份记录">${ico('History')}阅读记录</button>
      ${library?'':`<button id="deepExport" class="outline" ${current?'':'disabled'}>${ico('Download')}导出报告</button>`}</div></div>`;
    if(library){root.append(catalog.el);catalog.sync();return;}
    root.insertAdjacentHTML('beforeend',`
      <form id="deepForm"><div class="field">${ico('Search')}<input id="deepQuery" maxlength="160" autocomplete="off" aria-label="检索论文" placeholder="检索论文题名、关键词或 DOI"></div>
      <button id="deepSearch" class="primary">检索论文</button><button id="deepImport" type="button" class="outline">${ico('FileText')}${current?'加入 PDF':'导入 PDF'}</button>
      <input type="file" id="deepFile" accept="application/pdf,.pdf" hidden></form>
      <div class="desk-info"><span>${ico('ShieldCheck')} 检索词发送至 Crossref · PDF 仅在本机解析 · 调用模型前单独确认</span>
      <button id="deepExample" class="link">${ico('FlaskConical')}课程示例</button></div>
      <div class="desk-info"><span id="deepStatus" role="status"></span><button id="deepCancel" class="link" hidden>取消等待</button></div>
      ${current?`<div class="desk-grid"><section><div class="desk-section"><h2>${ico('LibraryBig')}资料与原文 <small>${papers.length}</small></h2></div>
        <p class="ev-caption">${esc(current.query)}</p>${sourcesHTML(papers)}</section><section>${review(papers,report)}</section></div>`:
        `<section class="desk-empty"><h2>开始阅读</h2><div class="desk-choices">
          <button data-example>${ico('Layers3')}<span><b>来源与检索失败</b><small>两段合成示例</small></span>${ico('ArrowRight')}</button>
          <button data-file>${ico('FileText')}<span><b>从本机 PDF 开始</b><small>12 MB 以内 · 最多 160 页 · 章节摘录</small></span>${ico('ArrowRight')}</button>
          <button data-query>${ico('Globe2')}<span><b>Muon Newton-Schulz</b><small>填入检索词</small></span>${ico('ArrowRight')}</button></div></section>`}`);
    $('#deepQuery').value=draft;
    if(current)mountLens($('#lens'),papers);
    $('#deepQuery').oninput=e=>{draft=e.target.value;};
    $('#deepForm').onsubmit=e=>{e.preventDefault();if(draft.trim())run('search',{query:draft.trim()});else $('#deepQuery').focus();};
    $('#deepFile').onchange=e=>{const file=e.target.files[0];e.target.value='';if(file)run('pdf',{},file);};
  }
  async function run(op,fields={},file=null){
    if(busy)return;
    if(file&&file.size>12*1024*1024){status('PDF 不能超过 12 MB。',true);return;}
    const request=busy=new AbortController(),paid=['report','ask'].includes(op);
    const timeout=setTimeout(()=>request.abort(),paid?80000:45000);
    const freeze=[...root.querySelectorAll('button:enabled:not(#deepCancel),input:enabled,textarea:enabled')];
    freeze.forEach(e=>e.disabled=true);status(describe[op]+'…');
    try{
      const headers={'Content-Type':file?'application/pdf':'application/json'};
      if(file&&current)headers['X-Study']=current.snapshot;
      const body=file||JSON.stringify({snapshot:current?.snapshot,...fields,...(paid?{model:state.model,confirmed:true}:{})});
      const response=await fetch('/api/reading/'+op,{method:'POST',body,headers,signal:request.signal});
      const data=await response.json();
      if(!response.ok)throw Error(data.error||'本机请求失败');
      if(!data.papers.length)throw Error('没有返回可核对的 DOI，请换用英文关键词。');
      if(data.report&&!Evidence.valid(data.papers,data.report))throw Error('来源编号无效。');
      const previous=current;current=data;
      if(previous&&(paid||op==='open'||op==='pdf'))Lens.inherit(previous.papers,data.papers,paid);
      if(op==='example'){
        const local=Lens.session(data.papers);
        local.field=0;local.draft='核验\n失败';
        if(trialDemo)Object.assign(local,{tab:'check',groups:Lens.parse(local.draft),openTrial:true});
      }
      history=[current,...history.filter(r=>!paid||r!==previous)].slice(0,12);
      render();
      if(op==='example'&&trialDemo&&matchMedia('(min-width:881px)').matches){
        const trial=$('#lensTrial');
        if(trial){
          const panel=trial.closest('.desk-grid>section');
          panel.scrollTop=trial.getBoundingClientRect().top-panel.getBoundingClientRect().top-12;
        }
      }
      if(op==='ask')Array.from(root.querySelectorAll('.ev-point')).pop()?.scrollIntoView({block:'center'});
      if(op==='pdf')$('#ref'+data.papers.length)?.scrollIntoView({block:'nearest'});
      if(op==='open')Evidence.focus(fields.paper+'.'+(1+previous.papers[fields.paper-1].parts.length));
    }catch(err){status(request.signal.aborted?'已停止等待。已发出的模型请求仍可能计费。':err.message==='Failed to fetch'?'本机服务未响应，请重启工作台。':err.message,true);}
    finally{clearTimeout(timeout);busy=null;freeze.forEach(e=>e.disabled=false);$('#deepCancel').hidden=true;}
  }
  function confirmModel(follow){
    if(!state.model.enabled){$('#settings').click();return;}
    const question=follow?$('#followQuestion').value.trim():'';
    if(follow&&!question){$('#followQuestion').focus();return;}
    const parts=Evidence.refs(current.papers),chars=parts.reduce((sum,x)=>sum+x.text.length,0);
    dialog(follow?'确认发送追问？':'确认生成分析？',`<p>${esc(state.model.name)} · ${esc(state.model.endpoint)}</p>
      <p>发送主题、相关标题及 ${parts.length} 段文字（约 ${chars} 字符，含已导入的 PDF 摘录）${follow?'，以及本次问题、报告和最近两轮问答':''}。不发送 PDF 文件或其他记录。可能产生 API 费用。</p>
      <div class="links"><button class="primary" id="deepConfirm">确认发送</button><button id="deepDismiss">取消</button></div>`);
    $('#deepConfirm').onclick=()=>{$('#modal').close();run(follow?'ask':'report',follow?{question}:{});};
    $('#deepDismiss').onclick=()=>$('#modal').close();
  }
  root.onclick=e=>{
    const b=e.target.closest('button');if(!b)return;
    if(b.id==='deepCancel'){busy?.abort();return;}
    if(busy)return;
    if(b.id==='caseLibrary'){Cases.open();return;}
    if(b.id==='toTopics'||b.id==='toReading'){library=b.id==='toTopics';render();return;}
    if(b.id==='hypothesisSearch'){
      library=true;render();catalog.set({topic:current.query.startsWith('本机 PDF')?'':current.query,idea:current.report.hypothesis.text});
      window.scrollTo(0,0);return;
    }
    if(b.dataset.pages!==undefined)showPages(current.papers[Number(b.dataset.pages)]);
    if(b.id==='deepNew'){library=false;current=null;draft='';render();$('#deepQuery').focus();}
    if(b.id==='deepExample'||b.hasAttribute('data-example')){if(library){library=false;render();}run('example');}
    if(b.hasAttribute('data-query')){draft=$('#deepQuery').value='Muon Newton-Schulz';$('#deepQuery').focus();}
    if(b.id==='deepImport'||b.hasAttribute('data-file'))$('#deepFile').click();
    if(b.dataset.pmc)run('open',{paper:Number(b.dataset.pmc)});
    if(b.dataset.cite)Evidence.focus(b.dataset.cite,b.dataset.quote);
    if(b.id==='deepRun'||b.id==='askRun')confirmModel(b.id==='askRun');
    if(b.id==='deepExport'){
      const md=Evidence.markdown(current.query,current.papers,current.report),a=document.createElement('a');
      a.href=URL.createObjectURL(new Blob(['\ufeff',md],{type:'text/markdown;charset=utf-8'}));
      a.download='BeyondMuon-'+current.snapshot.slice(0,8)+'.md';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),30000);
    }
    if(b.id==='deepHistory'){
      dialog('阅读记录',`<p>仅保留本页最近 12 条。刷新或关闭页面前请导出报告。</p>`+history.map((r,i)=>
        `<button class="desk-record" data-deep-record="${i}">${ico('BookOpen')}<span>${esc(r.query)} · ${r.papers.length} 份${r.report?' · 已分析':''}</span></button>`).join(''));
      $('#body').onclick=ev=>{const t=ev.target.closest('[data-deep-record]');if(!t)return;current=history[+t.dataset.deepRecord];library=false;$('#modal').close();render();};
    }
  };
  document.addEventListener('modelchange',()=>{if(!busy&&$('#deepRun')&&!current?.report)render();});
  render();
  if(location.hash==='#deep'&&!library&&(trialDemo||new URLSearchParams(location.search).get('compare')==='1'))run('example');
}

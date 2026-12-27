// The only transport is a transferred message port. The native side owns all secrets and URLs.
const researchChannel=(()=>{
  let port,receive=()=>{};
  const send=message=>{
    if(!port)return false;
    try{port.postMessage(JSON.stringify(message));return true;}catch{return false;}
  };
  window.addEventListener('message',e=>{
    if(port||e.data!=='bm:research:1'||e.ports.length!==1||window!==window.top)return;
    port=e.ports[0];
    port.onmessage=event=>{
      let data;try{data=JSON.parse(event.data);}catch{return;}
      if(data&&typeof data==='object')receive(data);
    };
    send({op:'status'});
  });
  return {send,listen(fn){receive=fn;if(port)send({op:'status'});}};
})();

function validOnline(data){
  const text=(s,n)=>typeof s==='string'&&s.length<=n;
  const papers=data?.papers,report=data?.report;
  if(!Array.isArray(papers)||!papers.length||papers.length>8||!papers.every(p=>p&&text(p.title,320)&&p.title.trim()&&
      text(p.venue,120)&&text(p.year,4)&&(!p.pmcid||/^PMC\d{1,12}$/.test(p.pmcid))&&
      (p.parts===undefined||Array.isArray(p.parts)&&p.parts.length<=8&&p.parts.every(x=>x&&text(x.label,60)&&text(x.text,1800)&&x.text.trim()))&&
      (['pdf','manual'].includes(p.kind)?p.parts?.length:text(p.doi,235)&&/^10\.\d{4,9}\/[^\s\x00-\x1f]+$/.test(p.doi))))return false;
  if(report?.comparison)return Evidence.valid(papers,report);
  return !report||(text(report.next,650)&&Array.isArray(report.leads)&&report.leads.length>0&&report.leads.length<=3&&
    report.leads.every(x=>x&&Number.isInteger(x.paper)&&x.paper>=1&&x.paper<=papers.length&&text(x.text,650)));
}

function createOnlineStudy({view,open,detach,save,local,copyDialog,hasReport}){
  const send=researchChannel.send;
  const presets=['matrix inverse square root','Muon Newton-Schulz','adaptive gradient methods'];
  let keyState='waiting',pending=null,serial=0,snapshot=null,draft=null,status='',failed=false,authError=false;
  const keyLabel=()=>({saved:'本机加密保存',session:'仅本次使用',none:'未设置',waiting:'等待安卓服务'})[keyState];
  const hasKey=()=>keyState==='saved'||keyState==='session';
  const doiUrl=p=>'https://doi.org/'+p.doi.split('/').map(encodeURIComponent).join('/');
  function tabs(web){
    return `<div class="net-mode" role="group" aria-label="检索范围">
      <button id="chooseLocal" aria-pressed="${!web}">${ico('Database')}本机检索</button>
      <button id="chooseOnline" aria-pressed="${web}">${ico('Globe2')}联网查文献</button></div>`;
  }
  function settings(){
    return `<div class="net-credentials"><button class="m-row net-key" data-config-key>${ico('KeyRound')}<span><b>DeepSeek 密钥</b>
      <small data-key-label>${keyLabel()}</small></span>${ico('ChevronRight')}</button>
      <button class="link" data-check-key hidden>${ico('ShieldCheck')}检测密钥</button></div>`;
  }
  function info(text,error=false,auth=false){status=text;failed=error;authError=auth;}
  function cancel(){
    if(!pending)return;
    send({op:'cancel',id:pending.id});clearTimeout(pending.timer);
    info(['report','ask'].includes(pending.op)?'已停止等待，已发送的请求仍可能计费。':'已取消。');pending=null;
  }
  function reset(){cancel();snapshot=null;draft=null;info('');}
  function sync(){
    const web=!!$('#webQuery');
    if(!web)cancel();
    const badge=$('#connection');
    badge.dataset.scope=web?'online':'local';
    badge.textContent=web?(pending?'请求中':'按次联网'):'本机离线';
    view.querySelectorAll('[data-key-label]').forEach(el=>el.textContent=keyLabel());
    view.querySelectorAll('.net-credentials [data-check-key]').forEach(el=>{el.hidden=!hasKey();el.disabled=!!pending;});
    if(!web)return;
    const ai=$('#aiRun');
    if(ai){
      ai.disabled=!!pending;
      ai.innerHTML=hasKey()?`${ico('ScrollText')}${open()?.online.report?'重新生成':'生成 AI 阅读报告'}`:`${ico('KeyRound')}设置 DeepSeek 密钥`;
    }
    $('#webRun').disabled=$('#webQuery').disabled=!!pending;
    view.querySelectorAll('#importPdf,#addExcerpt,#askRun,#webExport,[data-open-pmc]').forEach(b=>b.disabled=!!pending);
    const box=$('#webState');box.classList.toggle('failed',failed);
    const msg={search:'正在查询 Crossref…',open:'正在核对开放正文…',pdf:'正在读取 PDF…',manual:'正在加入摘录…',export:'正在保存文件…'};
    box.innerHTML=pending?`<span>${msg[pending.op]||'等待确认或生成报告…'}</span><button class="link" id="webCancel">${ico('X')}取消</button>`:esc(status);
    if(authError&&hasKey())box.innerHTML=`<div><p>${esc(status)}</p><div class="net-repair">
      <button class="link" data-check-key>${ico('ShieldCheck')}检测密钥</button>
      <button class="link" data-config-key>${ico('KeyRound')}更换密钥</button></div></div>`;
  }
  new MutationObserver(sync).observe(view,{childList:true});
  function start(op,fields){
    if(pending)return;
    // A new attempt must not inherit the last query's results or AI action.
    if(op==='search'){snapshot=null;detach();show();}
    const id=++serial;
    if(!send({id,op,...fields})){info('安卓联网服务未就绪，请重新打开应用。',true);sync();return;}
    // Android returns the user's document choice asynchronously, even after several minutes.
    const timer=['pdf','export'].includes(op)?null:setTimeout(()=>{
      if(pending?.id===id){cancel();info('等待超时，请稍后重试。',true);sync();}
    },op==='search'?36000:180000);
    pending={op,id,timer,...fields};info('');sync();
  }
  researchChannel.listen(data=>{
    if(data.type==='status'&&['none','saved','session'].includes(data.key)){keyState=data.key;sync();return;}
    if(!pending||pending.id!==data.id||!$('#webQuery'))return;
    const request=pending;clearTimeout(pending.timer);pending=null;
    if(data.type==='error'||data.type==='authError'){info(data.message,true,data.type==='authError');sync();return;}
    if(request.op==='export'&&data.type==='saved'){info('Markdown 文件已保存');sync();return;}
    const fresh=['search','pdf','manual','open'].includes(request.op)&&data.type==='results';
    if(fresh&&Array.isArray(data.papers)&&data.papers.length===0){
      snapshot=null;info('本次没有可核对的 DOI 题录，请换用英文关键词。',true);show();return;
    }
    const old=open();
    const payload=fresh?{papers:data.papers}:['report','ask'].includes(request.op)&&data.type==='report'&&data.report&&old?
      {...old.online,report:data.report}:null;
    if(!validOnline(payload)){info('收到的题录或引用不完整，未保存。',true);sync();return;}
    if(fresh&&old&&request.op!=='search')Lens.inherit(old.online.papers,payload.papers,false);
    if(fresh)snapshot=data.id;
    const ok=save(request.op==='search'?request.query:old?.query||payload.papers[0].title.slice(0,160),payload);
    info(ok?(fresh?'资料已保存到本机':'阅读报告已保存到本机'):'无法保存，请先复制本次结果。',!ok);
    show();window.scrollTo(0,0);
    if(request.op==='ask')Array.from(view.querySelectorAll('.ev-point')).pop()?.scrollIntoView({block:'center'});
    if(request.op==='open')Evidence.focus(request.paper+'.'+(1+(old.online.papers[request.paper-1].parts?.length||0)));
  });
  function markdown(record){
    const {papers,report}=record.online;
    if(Evidence.refs(papers).length)return Evidence.markdown(record.query,papers,report);
    const lines=['# '+record.query,'','来源：Crossref 题录 · '+stamp(record.time),'未核对论文全文。'];
    if(report){
      lines.push('','## AI 阅读建议（DeepSeek）',...report.leads.map(x=>`- [${x.paper}] ${x.text}`),'','下一步：'+report.next);
    }
    lines.push('','## 来源',...papers.map((p,i)=>`[${i+1}] ${[p.title,p.venue,p.year].filter(Boolean).join(' · ')}\n${doiUrl(p)}`));
    return lines.join('\n')+'\n'+Lens.markdown(papers,Evidence.md).join('\n');
  }
  function results(record){
    const {papers,report}=record.online;
    const refs=Evidence.refs(papers);
    return `<h2 class="net-subject">${esc(record.query)}</h2>
      <div class="net-files"><span class="tiny">${papers.length} 份资料 · ${refs.length} 段</span>
      <button id="webCopy" class="link">${ico('FileText')}复制</button><button id="webExport" class="link">${ico('Download')}导出</button></div>
      ${snapshot?'<button id="aiRun" class="net-action"></button>':'<p class="net-caption">本机存档 · 重新检索或导入后可生成新报告</p>'}
      ${report?.comparison?`<section class="net-report"><h2>深度阅读报告</h2>${Evidence.reportHTML(report,!!snapshot)}</section>`:
      report?`<section class="net-report"><h2>AI 阅读建议</h2><div class="net-caption">DeepSeek · 仅依据题录，未读全文</div>
        ${report.leads.map(x=>`<button class="link" data-source="${x.paper}">${ico('BookOpen')}来源 [${x.paper}]</button><p>${esc(x.text)}</p>`).join('')}
        <h3>下一步核验</h3><p>${esc(report.next)}</p></section>`:''}
      <div id="lens"></div><div class="m-head local-topline"><h2>文献来源</h2></div>
      ${papers.map((p,i)=>`<article class="net-paper" id="ref${i+1}"><span>${String(i+1).padStart(2,'0')}</span>
        <div><h3>${esc(p.title)}</h3><small>${esc([p.year,p.venue].filter(Boolean).join(' · '))}</small>
        ${p.doi?`<button data-doi="${i}" title="查看和复制 DOI 地址">${ico('ArrowUpRight')}<span>${esc(p.doi)}</span></button>`:''}
        ${Evidence.fragments(p,i,p.kind&&i===papers.length-1)||'<small>仅题录 · 无摘要</small>'}
        ${p.pmcid?`<small>Europe PMC · ${esc(p.pmcid)}</small>`:snapshot&&p.doi?`<button data-open-pmc="${i+1}">${ico('Globe2')}查开放正文</button>`:''}</div></article>`).join('')}`;
  }
  function show(){
    const record=open();
    view.innerHTML=`<div class="m-title local-title"><h1>深度阅读</h1><button class="link" data-action="account">${ico('History')}历史</button></div>
      ${tabs(true)}<form id="webForm" class="local-search"><div class="field">${ico('Search')}<input id="webQuery" maxlength="160" aria-label="论文关键词" placeholder="论文关键词或题名" autocomplete="off" enterkeyhint="search"></div>
      <button id="webRun" type="submit" class="primary">检索</button></form>
      ${!record||snapshot?`<div class="net-files"><button id="importPdf" class="link">${ico('FileText')}${record?'加入':'导入'} PDF</button><button id="addExcerpt" class="link">${ico('NotebookPen')}手动摘录</button></div>`:''}
      <p class="net-caption">${ico('ShieldCheck')}Crossref 接收检索词 · 查开放正文时仅向 Europe PMC 发送 DOI · 摘录存本机</p>
      <div id="webState" class="net-state" role="status"></div>
      ${record?results(record):`<div class="local-presets"><h2>检索示例</h2>${presets.map((s,i)=>`<button data-preset="${i}">${s}${ico('ArrowRight')}</button>`).join('')}</div>`}
      ${settings()}`;
    if(record)mountLens($('#lens'),record.online.papers);
    const input=$('#webQuery');input.value=draft??(record?.online.papers[0]?.kind?'':record?.query??'');
    input.oninput=()=>{draft=input.value;};
    $('#webForm').onsubmit=e=>{
      e.preventDefault();const query=input.value.trim();
      if(!query){info('请输入论文关键词。',true);sync();return;}
      input.blur();draft=query;
      const run=()=>start('search',{query});
      if(hasReport(query)){
        dialog('重新查文献？','<p>检索成功将替换本机的同题报告。</p><button class="primary" id="replacePaper">确认检索</button>');
        $('#replacePaper').onclick=()=>{$('#modal').close();run();};
      }else run();
    };
    sync();
  }
  function changeSources(action){
    if(!open()?.online.report){action();return;}
    dialog('变更研究材料？','<p>成功后将替换本次报告与追问。需要留存时请先导出。</p><button id="replaceSources" class="primary">继续</button>');
    $('#replaceSources').onclick=()=>{$('#modal').close();action();};
  }
  function manual(){
    dialog('手动摘录',`<div class="excerpt-form"><input id="excerptTitle" placeholder="文献题名" maxlength="100">
      <input id="excerptPage" type="number" min="1" max="99999" placeholder="原文页码"><textarea id="excerptText" maxlength="1800" rows="5" placeholder="粘贴 12 至 1800 个字符"></textarea>
      <p class="net-caption" id="excerptError">本机保存 · 页码与内容由你核对</p><button id="addManual" class="primary">加入资料</button></div>`);
    $('#addManual').onclick=()=>{
      const title=$('#excerptTitle').value.trim(),page=Number($('#excerptPage').value),text=$('#excerptText').value.trim();
      if(!title||!Number.isInteger(page)||page<1||page>99999||text.length<12){$('#excerptError').textContent='请核对题名、页码与摘录长度。';return;}
      $('#modal').close();start('manual',{snapshot:snapshot||0,title,page,text});
    };
  }
  view.addEventListener('click',e=>{
    const b=e.target.closest('button');if(!b)return;
    if(b.id==='chooseLocal'&&$('#webQuery')){cancel();local();return;}
    if(b.hasAttribute('data-check-key')){
      if(pending||!hasKey())return;
      if(!send({op:'checkKey'}))dialog('安卓服务未连接','<p>请重新打开应用，然后重试。</p>');
    }else if(b.hasAttribute('data-config-key')||(b.id==='aiRun'&&!hasKey())){
      if(pending)return;
      if(!send({op:'configure'}))dialog('安卓服务未连接','<p>请重新打开应用，然后重试。</p>');
    }else if(b.id==='aiRun'&&snapshot)start('report',{snapshot});
    if(b.id==='webCancel'){cancel();sync();}
    if(b.id==='webCopy')copyDialog('研究记录 · Markdown',markdown(open()));
    if(b.id==='webExport'){
      const text=markdown(open());
      if(text.length>180000||JSON.stringify(text).length>239900)copyDialog('超出文件接口上限 · 复制完整报告',text);
      else start('export',{text});
    }
    if(b.id==='importPdf')changeSources(()=>start('pdf',{snapshot:snapshot||0}));
    if(b.id==='addExcerpt')changeSources(manual);
    if(b.dataset.openPmc)changeSources(()=>start('open',{snapshot,paper:Number(b.dataset.openPmc)}));
    if(b.dataset.cite)Evidence.focus(b.dataset.cite,b.dataset.quote);
    if(b.id==='askRun'&&snapshot){
      const question=$('#followQuestion').value.trim();
      if(!question){$('#followQuestion').focus();return;}
      $('#followQuestion').blur();start('ask',{snapshot,question});window.scrollTo(0,0);
    }
    if(b.dataset.preset!==undefined&&!pending){draft=presets[b.dataset.preset];$('#webQuery').value=draft;$('#webQuery').focus();}
    if(b.dataset.doi!==undefined)copyDialog('DOI 地址',doiUrl(open().online.papers[b.dataset.doi]));
    if(b.dataset.source)$('#ref'+b.dataset.source)?.scrollIntoView({block:'center'});
  });
  return {show,tabs,settings,reset};
}

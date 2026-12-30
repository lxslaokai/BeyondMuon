import {plan,run,providers,outcomes} from './batch.mjs';
import {analyze} from './innovation.mjs';
import {review} from './review.mjs';

const button=(id,icon,text,kind='link')=>`<button type="button" id="${id}" class="${kind}">${ico(icon)}${text}</button>`;
const back=button('batchBack','ChevronLeft','返回');
const label=i=>[i.base?'研究起点':i.relation,i.extra?'疑似附属材料':i.label,i.error?'上次失败':''].filter(Boolean).join(' · ');

export function mount(root,job,input,s,docs,exit){
  const get=sel=>root.querySelector(sel),modal=$('#modal');
  const active=()=>modal.open&&root.isConnected&&!root.hidden;
  const inspect=()=>api('/api/reading/plan?job='+job);
  let changed=false,stopping=false,preview,selected;
  const names=new Map(input.results.map(r=>[r.row.ref,r.row.title]));
  async function choose(retry=null){
    root.innerHTML='<p role="status">正在核对本机任务…</p>';
    let snapshot;
    try{snapshot=await inspect();}
    catch(e){if(active())root.innerHTML=`${back}<p class="warn" role="alert">${esc(e.message)}</p>`;return;}
    if(!active())return;
    const m=analyze({...input,settings:s.hypothesis});
    preview=plan(m,snapshot);
    const {items,recommended,free,limit,busy}=preview;
    const available=items.filter(i=>!i.reason),blocked=items.filter(i=>i.reason);
    selected=new Set(retry?preview.retry.filter(ref=>retry.includes(ref)):recommended);
    const order=i=>selected.has(i.ref)?0:i.error?1:2;
    available.sort((a,b)=>order(a)-order(b));
    root.innerHTML=`<div class="bt-head">${back}<h3>${esc(input.idea.title)}</h3><span>任务剩余 ${free} / ${limit} 个名额</span></div>
      <div class="bt-tools"><div class="field">${ico('Search')}<input id="batchFilter" type="search" placeholder="题名、编号或来源" aria-label="筛选批次来源"></div>
      <select id="batchKind" aria-label="资料类型"><option value="">全部 ${available.length} 份</option><option value="P">论文</option><option value="T">专利</option><option value="checked">已选</option></select>
      ${button('batchSuggested','ListChecks','推荐')}${button('batchClear','X','清空')}${preview.retry.length?button('batchFailures','RotateCcw','仅选失败项'):''}</div>
      ${busy||!free?`<p class="warn">${busy?'本任务正在读取原文，请稍后重新打开。':'任务已满。请先在原文复核中移除不需要的材料。'}</p>`:''}
      <div id="batchList">${available.map(i=>`<label class="bt-item"><input type="checkbox" value="${esc(i.ref)}" aria-label="选择 ${esc(i.ref)}">
        <span><b>${esc(i.ref)}</b> ${esc(i.title)}<small>${esc(label(i))}</small></span>
        <span>${providers[i.target.kind]}<small>${esc(i.target.id)}</small></span></label>`).join('')}
        <p id="batchEmpty" class="tiny" hidden>没有匹配的待选来源。</p></div>
      ${blocked.length?`<details><summary>不参与本批次 · ${blocked.length} 份</summary>${blocked.map(i=>`<p>${esc(i.ref+' · '+i.reason+' · '+i.title)}</p>`).join('')}</details>`:''}
      <div class="bt-confirm"><div><strong id="batchCount" role="status"></strong><p class="tiny" id="batchRefs"></p></div>
        ${button('batchStart','Globe2','确认并读取','primary')}</div>
      <p class="tiny">仅向所列来源逐份提交公开编号，不发送技术词、假设或本机 PDF。开放段落与索引权项可能不完整。</p>`;
    const inputs=[...root.querySelectorAll('#batchList input')];
    const byRef=new Map(items.map(i=>[i.ref,i]));
    function update(){
      const q=get('#batchFilter').value.trim().toLowerCase(),kind=get('#batchKind').value;
      let n=0;
      for(const x of inputs){
        const i=byRef.get(x.value);
        x.checked=selected.has(x.value);x.disabled=busy||(!x.checked&&selected.size>=free);
        const match=(kind==='checked'?x.checked:i.ref.startsWith(kind))&&
          [i.ref,i.title,i.target.id,providers[i.target.kind]].join(' ').toLowerCase().includes(q);
        x.parentElement.hidden=!match;if(match)n++;
      }
      get('#batchEmpty').hidden=n>0;
      get('#batchCount').textContent=`已选 ${selected.size} 份`;
      get('#batchRefs').textContent=[...selected].join(' · ')||'尚未选择材料';
      get('#batchStart').disabled=busy||!selected.size||selected.size>free;
    }
    get('#batchFilter').oninput=update;get('#batchKind').onchange=update;
    get('#batchList').onchange=e=>{const x=e.target;if(x.checked)selected.add(x.value);else selected.delete(x.value);update();};
    for(const [id,refs] of [['batchSuggested',recommended],['batchClear',[]],['batchFailures',preview.retry]]){
      const b=get('#'+id);if(b)b.onclick=()=>{selected=new Set(refs);update();};
    }
    get('#batchStart').onclick=start;
    update();modal.scrollTop=0;get('#batchFilter').focus({preventScroll:true});
  }
  function progress(entries,done=false){
    if(!active())return;
    const n=entries.filter(e=>e.at).length;
    get('#batchProgress').value=n;
    get('#batchCount').textContent=done?`本批可比对 ${entries.filter(e=>e.status==='ok').length} / ${entries.length} 份`:
      stopping?'当前请求结束后停止':`已处理 ${n} / ${entries.length} 份`;
    get('#batchResults').innerHTML=entries.map(e=>`<div class="bt-result"><div><b>${esc(e.ref)}</b> ${esc(names.get(e.ref))}
      <small>${providers[e.kind]} · ${esc(e.id)}</small>${e.message?`<small class="warn">${esc(e.message)}</small>`:''}</div>
      <strong class="${e.status==='ok'?'bt-ok':e.status==='failed'?'warn':''}">${outcomes[e.status]}</strong></div>`).join('');
  }
  async function start(){
    stopping=false;changed=true;
    root.innerHTML=`<div class="bt-head"><h3 role="status" id="batchCount"></h3>${button('batchStop','Square','停止后续','outline')}</div>
      <progress id="batchProgress" max="${selected.size}" value="0"></progress><div id="batchResults"></div>
      <div id="batchFinish" class="bt-tools"></div><p class="tiny" role="status" id="batchNotice"></p>`;
    modal.scrollTop=0;get('#batchStop').focus();
    get('#batchStop').onclick=e=>{stopping=true;e.currentTarget.disabled=true;get('#batchCount').textContent='当前请求结束后停止';};
    const alive=()=>active()&&!stopping&&!state.offline;
    const accept=doc=>{
      const result=review(input.results.find(r=>r.row.ref===doc.ref).row,doc,input.groups);
      docs.set(doc.ref,doc);delete s.errors[doc.ref];
      return ['empty','unparsed'].includes(result.state)?result.state:'ok';
    };
    let entries;
    try{
      entries=await run({preview,selected:[...selected],confirmed:true,inspect,alive,accept,progress,
        request:ref=>api('/api/reading/original',{job,ref,confirmed:true})});
    }catch(e){if(active())root.innerHTML=`${back}<p role="alert" class="warn">${esc(e.message)}</p>`;return;}
    const failed=entries.filter(e=>e.status==='failed');
    for(const e of failed)s.errors[e.ref]=e.message;
    s.history=[...(s.history||[]),entries.map(e=>({...e,outcome:outcomes[e.status]}))].slice(-10);
    if(!active())return;
    get('#batchStop').hidden=true;
    progress(entries,true);
    await synchronize();
  }
  async function synchronize(){
    get('#batchFinish').replaceChildren();
    get('#batchNotice').textContent='正在核对本机保留的材料…';
    try{
      const current=await api('/api/reading/originals?job='+job);
      docs.clear();for(const doc of current){docs.set(doc.ref,doc);delete s.errors[doc.ref];}
    }catch{
      if(!active())return;
      get('#batchNotice').textContent='本机材料未同步，已暂停分析。重新同步不会再次请求外部来源。';
      get('#batchFinish').innerHTML=button('batchSync','RotateCcw','重新同步','outline');
      get('#batchSync').onclick=synchronize;return;
    }
    if(!active())return;
    get('#batchNotice').textContent='';
    const failed=s.history.at(-1).filter(e=>e.status==='failed'&&!docs.has(e.ref));
    get('#batchFinish').innerHTML=back+(failed.length?button('batchRetry','RotateCcw','重选失败项','outline'):'')+
      button('batchCompare','Layers3','查看交叉比对','primary');
    if(failed.length)get('#batchRetry').onclick=()=>choose(failed.map(e=>e.ref));
    get('#batchCompare').focus({preventScroll:true});
  }
  root.onclick=e=>{
    const id=e.target.closest('button')?.id;
    if(id==='batchBack'||id==='batchCompare'){root.onclick=null;exit(changed,id==='batchCompare');}
  };
  choose();
}

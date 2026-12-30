'use strict';
const $ = selector => document.querySelector(selector);
const esc = value => String(value ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const ico = name => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${icons[name]}</svg>`;
document.querySelectorAll('[data-icon]').forEach(el => el.outerHTML = ico(el.dataset.icon));
const methods = {Baseline:'基线', Candidate:'候选方案', Short:'短路径'};
const sources = {arxiv:'arXiv',crossref:'Crossref',patents:'Google Patents',epmc:'Europe PMC',s2pat:'Semantic Scholar 专利'};
const patentQuery=t=>['patents','epmc','s2pat'].includes(t.source);
const statuses = {running:'进行中',done:'已完成',cancelled:'已取消',failed:'未完成'};
const state = {data:null,mode:'demo',tab:'overview',metric:'ms',job:null,active:null,token:0,model:{},draft:''};
const portable=JSON.parse($('#portable')?.textContent||'null');
const stamp = value => new Date(value).toLocaleString('zh-CN',{hour12:false, year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit'});
function external(url,title){
  if(!/^https?:\/\//.test(url)) return esc(title);
  return `<a target="_blank" rel="noopener noreferrer" href="${esc(url)}">${esc(title)} ${ico('ArrowUpRight')}</a>`;
}
async function api(url,payload){
  if(portable){
    if(!payload&&Object.hasOwn(portable,url))return portable[url];
    throw Error('随身阅读版不连接研究服务');
  }
  const opts = payload ? {method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload)} : {};
  let response;
  try{response=await fetch(url,opts);}
  catch(e){
    if(url.startsWith('/api/'))disconnected();
    throw e;
  }
  const body = await response.json();
  if(!response.ok) throw Error(body.error || `HTTP ${response.status}`);
  return body;
}
function disconnected(){
  if(state.offline)return;
  state.offline=true;
  ++state.token;
  $('#notice').hidden=false;
  $('#connection').textContent='离线阅读';
  for(const id of ['history','settings','exit','live','run','analysisMode','margin','cancel']){
    const el=$('#'+id);if(el)el.disabled=true;
  }
  $('#download')?.remove();
  document.dispatchEvent(new Event('disconnected'));
}
$('#reconnect').onclick=()=>location.reload();
function error(err){
  $('#error').hidden=!err;
  $('#error').textContent=err?.message==='Failed to fetch'?'本机服务未响应，请重新打开启动器。':err?.message||'';
}
function dialog(title,html){
  $('#dialogTitle').textContent=title;
  $('#body').innerHTML=html;
  $('#modal').showModal();
  $('#modal').scrollTop=0;
}
$('#close').onclick=()=>$('#modal').close();
const arrow = (id,title)=>`<button class="link" id="${id}">${title}${ico('ChevronRight')}</button>`;
function metrics(d){
  const demo=d.mode==='demo';
  const rows=[['BookOpen','论文线索',d.papers.length,'条','papers'],['Lightbulb','候选思路',d.ideas.length,'项','ideas'],
    demo?['FlaskConical','演示方案',Object.keys(d.stats).length,'组','stats']:['ScrollText','专利线索',d.patents.length,'条','patents'],
    demo?['Clock3','演示步骤',d.events.length,'步','trace']:['CircleAlert','失败查询',d.failures,'次','trace']];
  return rows.map(([icon,title,num,unit,key])=>`<button class="stat" data-go="${key}" title="${key==='trace'?'查询明细':key==='ideas'?'创新与查新':key==='stats'?'实验对照':'相关题录'}">
    <span class="symbol">${ico(icon)}</span><span class="reading"><span>${title}</span><strong>${num}<small>${unit}</small></strong></span>${ico('ChevronRight')}</button>`).join('');
}
const measures={ms:'单步耗时',val:'验证损失',test:'测试损失'};
function chart(d){
  const metric=state.metric, time=metric==='ms', unit=time?'ms':'bit/byte';
  const peak=Math.max(...Object.values(d.stats).map(s=>s[metric]));
  const interval=Math.ceil(peak/(time?4:5)), ticks=time?4:5, top=interval*ticks;
  const axis=Array.from({length:ticks+1},(_,i)=>`<span><b>${(ticks-i)*interval}</b></span>`).join('');
  const columns=Object.entries(d.stats).map(([name,s])=>{
    const cls=name===d.winner?'selected':name==='Baseline'?'ref':'';
    const diff=time?100*(s.ms/d.stats.Baseline.ms-1):s[metric]-d.stats.Baseline[metric];
    const delta=name==='Baseline'?'基准':(diff>0?'+':'')+diff.toFixed(time?2:5)+(time?'%':'');
    const value=s[metric].toFixed(time?3:5);
    return `<button class="column ${cls}" data-method="${name}" style="--height:${100*s[metric]/top}%" title="${methods[name]} · ${measures[metric]} ${value} ${unit} · ${name===d.winner?'已选中':s.accept?'通过验证阈值':'未通过验证阈值'}">
      <span class="barfill"><strong>${value}</strong></span><span class="method">${methods[name].replace('Baseline ','')}</span><span class="delta">${delta}</span></button>`;
  });
  return `<section class="section figures"><div class="row"><h2>${ico('ChartColumn')}演示方案对照</h2><div class="seg" role="group" aria-label="对照指标">
    ${Object.entries(measures).map(([key,label])=>`<button data-metric="${key}" aria-pressed="${key===metric}" class="${key===metric?'on':''}">${label}</button>`).join('')}</div></div>
    <div class="plot-info tiny"><span>${time?'中位数':'均值'} · ${unit} · 越低越好</span><span>相对基线的${time?'变化率':'差值'}</span></div>
    <div class="plot" role="group" aria-label="${measures[metric]}对照，单位 ${unit}"><div class="axis" aria-hidden="true">${axis}</div>${columns.join('')}</div>
    <div class="row chartfoot"><div class="tiny legend"><i></i>验证集筛选：${methods[d.winner]}<span>固定演示数据</span></div>${arrow('toStats','筛选依据')}</div></section>`;
}
function methodDetails(d,key){
  const s=d.stats[key],cutoff=d.stats.Baseline.val+d.margin;
  const result=!s.accept?'未通过验证阈值':key===d.winner?'通过阈值，单步耗时最低':'通过阈值，耗时高于入选组';
  const rows=Object.entries(measures).map(([k,label])=>`<div class="row method-value"><span>${label}${k==='ms'?'中位数':'均值'}</span><strong>${s[k].toFixed(k==='ms'?3:5)} ${k==='ms'?'ms':'bit/byte'}</strong></div>`).join('');
  dialog(`${methods[key]} · 实验详情`,`${rows}<div class="note ${s.accept?'good':''}"><b>${result}</b><br>验证损失上限 ${cutoff.toFixed(5)} bit/byte，容差 ${d.margin}。</div><p class="tiny">合成示例，测试集不参与筛选。</p><div class="links"><button id="compare" class="primary">${ico('FlaskConical')}全部实验</button></div>`);
  $('#compare').onclick=()=>{$('#modal').close();render(d,'stats');$('#margin').focus();};
}
const levels={priority:'优先复核',possible:'可能相关',unknown:'信息不足',weak:'弱相关'};
function levelSelect(id,value=''){
  return `<select id="${id}" aria-label="相关性"><option value="">全部相关性</option>${Object.entries(levels).map(([k,v])=>`<option value="${k}" ${k===value?'selected':''}>${v}</option>`).join('')}</select>`;
}
function evidenceBasis(r){
  const rel=r.relevance;
  return [rel.reason,rel.title.length?'题名：'+rel.title.join('、'):'',rel.abstract.length?'摘要：'+rel.abstract.join('、'):''].filter(Boolean).join(' · ');
}
function relevanceLine(r){
  const rel=r.relevance;
  if(!rel)return '';
  return `<div class="rel-line"><b class="rel-${esc(rel.level)}">${esc(rel.label)}</b><span>${esc(evidenceBasis(r))}</span></div>`;
}
function entry(r){
  const info = [r.year,...r.sources.map(s=>sources[s]),r.hits.join(' / ')].filter(Boolean).join('　·　');
  return `<div class="item">${r.ref?`<span class="ref-no">${esc(r.ref)}</span>`:''}${external(r.url,r.title)}
    <div class="tiny">${esc(info)}${r.relevance&&!r.snippet?'　·　仅题录':''}</div>${relevanceLine(r)}
    ${r.snippet?`<details><summary>摘要片段</summary><p>${esc(r.snippet)}</p>${r.snippetUrl&&r.snippetUrl!==r.url?external(r.snippetUrl,'摘要来源'):''}</details>`:''}</div>`;
}
function repairEvidence(v,detail=false){
  if(!v)return '';
  const lead='<p>这是公开演示数据，用来展示研究 Agent 如何把检索、来源核验、候选假设和报告导出串成一个可回看的流程。</p><p><b>重要边界：</b>页面中的数值和题录是软件演示，不是论文实验结果、查新结论或专利意见。</p>';
  if(!detail)return lead;
  return `<section class="section finding"><h2>${ico('ScanSearch')}公开演示 · 证据边界</h2>${lead}
    <p>真实研究任务应在原文、附录或专利权利要求中逐段核验，并把失败请求和未核对项保留在报告里。</p></section>`;
}
function confirmation(v){
  return `<section class="section"><h2>${ico('FlaskConical')}公开演示对照</h2><p>下方只展示前端如何读取结构化结果、切换指标和导出报告，不承载内部实验数值。</p></section>`;
}
function reviewButton(d,i=0){
  return state.originals&&!state.offline&&d.mode==='live'&&d.ideas[i]?.screen?
    `<span class="review-actions"><button class="review-open" data-original="${i}">${ico('BookOpen')}原文复核${ico('ChevronRight')}</button>
      ${state.innovation?`<button class="outline" data-innovation="${i}">${ico('Lightbulb')}创新与反证</button>`:''}</span>`:'';
}
async function openReview(i,analysis=false){
  const data=state.data,job=state.job;
  try{
    const panel=await import('./review-ui.mjs');
    if(state.data===data&&state.job===job&&!$('#modal').open)await panel.openReview(data,job,i,analysis);
  }catch(e){error(e);}
}
async function showInnovationExample(){
  const panel=await import('./innovation-ui.mjs');
  if(state.innovation&&state.mode==='demo'&&!$('#modal').open)panel.example();
}
function overview(d){
  const demo=d.mode==='demo';
  const top=d.levels?[...d.papers,...d.patents].filter(r=>r.relevance.level==='priority'):d.papers;
  const distribution=d.levels?`<div class="level-bar">${Object.entries(levels).map(([k,v])=>
    `<button class="rel-${k}" data-level="${k}" title="筛选${v}">${v}<strong>${d.levels[k]}</strong>${ico('ChevronRight')}</button>`).join('')}</div>`:'';
  const html=`<div class="section finding"><div class="row"><h2>${ico('ScanSearch')}${demo?'演示说明':'检索摘要'}</h2>${arrow('toIdeas',demo&&d.comparisons?.length?'查新对照 · '+d.comparisons.length+' 组':'查看查新依据')}</div>
    ${demo?repairEvidence(d.innovation):`<p>${esc(d.summary)}</p>${distribution}${reviewButton(d)}`}
    ${demo&&state.innovation?`<button id="innovationExample" class="review-open">${ico('Lightbulb')}创新与反证 · 合成示例${ico('ChevronRight')}</button>`:''}
    ${d.repo?`<div class="item">${external(d.repo.url,d.repo.name)}<p>${esc(d.repo.description)}</p></div>`:''}</div>`;
  return html+(demo?confirmation(d.innovation)+'<h2>演示方案对照</h2>'+chart(d):`<div class="section"><div class="row"><h2>优先复核</h2>${arrow('toPapers','全部题录')}</div>
    ${top.slice(0,4).map(entry).join('')||'<p>暂无优先复核项，其他线索保留在全部题录中。</p>'}</div>`);
}
function paperList(d,kind='',container=$('#content')){
  const prefix=container.id==='content'?'':'lib-';
  const field=id=>container.querySelector('#'+prefix+id);
  const rows=d.papers.concat(d.patents);
  const order=Object.keys(levels);
  if(d.levels)rows.sort((a,b)=>order.indexOf(a.relevance.level)-order.indexOf(b.relevance.level));
  const names=[...new Set(rows.flatMap(r=>r.sources))];
  container.innerHTML=`<div class="filters"><div class="field">${ico('Search')}<input id="${prefix}filter" type="search" placeholder="题名、摘要、年份或编号" aria-label="筛选题录"></div>
    ${d.levels?levelSelect(prefix+'level'):''}
    ${d.mode==='live'?`<select id="${prefix}kind" aria-label="题录类型"><option value="">全部类型</option><option value="papers">论文</option><option value="patents">专利</option></select>`:''}
    <select id="${prefix}source" aria-label="来源"><option value="">全部来源</option>${names.map(s=>`<option value="${s}">${sources[s]}</option>`).join('')}</select></div>
    <div class="row filterbar"><span class="tiny" id="${prefix}count" role="status"></span>
      <button id="${prefix}clearFilters" class="link" hidden>${ico('RotateCcw')}清空筛选</button></div><div id="${prefix}rows"></div>`;
  function apply(){
    const q=field('filter').value.trim().toLowerCase(), src=field('source').value;
    const pool=field('kind')?.value?d[field('kind').value]:rows;
    const level=field('level')?.value;
    const list=pool.filter(r=>(!level||r.relevance?.level===level)&&(!src||r.sources.includes(src))&&
      [r.ref,r.title,r.snippet,r.year,...r.hits].join(' ').toLowerCase().includes(q));
    field('count').textContent=`${list.length} / ${rows.length} 条线索 · ${d.mode==='demo'?'固定示例排序':d.levels?'题名与摘要筛查':'题名关键词匹配排序'}`;
    field('clearFilters').hidden=!(field('filter').value||src||level||field('kind')?.value);
    field('rows').innerHTML=list.map(entry).join('')||`<div class="no-results">${ico('ScanSearch')}${rows.length?'没有符合筛选条件的题录':'本次检索未返回题录'}</div>`;
  }
  field('clearFilters').onclick=()=>{
    field('filter').value=field('source').value='';
    if(field('kind'))field('kind').value='';
    if(field('level'))field('level').value='';
    apply();field('filter').focus();
  };
  field('filter').oninput=field('source').onchange=apply;
  if(field('kind')){field('kind').value=kind;field('kind').onchange=apply;}
  if(field('level'))field('level').onchange=apply;
  apply();
}
function screening(s){
  if(!s)return '';
  const refs=list=>list.map(k=>`<button class="cite-ref" data-evidence="${esc(k)}" title="查看题录 ${esc(k)}">${esc(k)}</button>`).join('');
  return `<section class="screening"><div class="row"><h3>技术词复核</h3><b>${esc(s.label)}</b></div>
    ${s.features.map(g=>`<div class="term-row"><strong>${esc(g.term)}</strong><div>
      ${g.direct.length?'直接反查 '+refs(g.direct):'<span class="tiny">直接反查未见</span>'}
      ${g.background.length?'<span>主题参照 '+refs(g.background)+'</span>':''}
      ${g.caution.length?'<span class="warn">疑似否定 '+refs(g.caution)+'</span>':''}</div></div>`).join('')}
    ${s.joint.length?'<div>同一题录 '+refs(s.joint)+'</div>':''}
    <div class="screen-next">${ico('ArrowRight')}<span>${esc(s.next)}</span></div></section>`;
}
function ideas(d){
  const demo=d.mode==='demo';
  return repairEvidence(d.innovation,true)+`<h2>${demo?'公开演示思路':'候选与反查'}</h2><div class="tiny">${esc(d.origin)} · ${demo?'流程示例，不能替代原文核验':'候选假设，尚未实验验证'}</div>`+
    d.ideas.map((v,i)=>{
      const hits=d.trace.filter(t=>v.hits?.includes(t.id));
      const checks=hits.filter(patentQuery);
      const patentCount=checks.length&&checks.every(t=>t.error)?'专利未查成':
        `专利 ${v.review?.patents} 条${checks.some(t=>t.error)?'（部分来源）':''}`;
      const candidates=d.papers.concat(d.patents).filter(r=>r.hits.some(h=>v.hits?.includes(h)));
      return `<article class="item"><div class="cap">思路 0${i+1}</div><h2>${esc(v.title)}</h2>
        ${v.review?`<p class="hit-count">直接反查：论文 ${v.review.papers} 条 · ${patentCount} · <span class="${v.review.failures?'warn':''}">失败 ${v.review.failures} 次</span></p>`:''}
        ${screening(v.screen)}<p><b>反证与限制：</b>${esc(v.risk)}</p><p><b>验证方案：</b>${esc(v.test)}</p>
        <div class="query">${esc(v.query)}</div><div class="tiny">${hits.map(t=>`${t.id} ${sources[t.source]} · ${esc(t.error||t.count+' 条')}`).join('　')}</div>
        <div class="links">${reviewButton(d,i)}${external('https://patents.google.com/?q='+encodeURIComponent(v.query),'复查专利')}
        ${external('https://search.crossref.org/?q='+encodeURIComponent(v.query),'复查论文')}
        ${!demo&&!portable&&!state.companion?`<button class="link" data-investigate="${i}">${ico('ScanSearch')}多库反查</button>`:''}</div>
        ${hits.length?`<details><summary>反查返回的题名（${candidates.length}）</summary>${candidates.map(entry).join('')||'无可核对的返回记录。'}</details>`:''}</article>`;
    }).join('')+`<div class="note">${demo?'公开演示不包含内部实验或专利材料。':'题名不能代替专利权利要求或全文比对。'}自动检索未命中不能证明首创。</div>`;
}
function experiments(d){
  const choices=[0,.005,.01,.05,.1,.12,.2,.4];
  const rows=Object.entries(d.stats).map(([n,s])=>`<tr class="${n===d.winner?'win':''}"><td>${methods[n]}</td><td>${s.val.toFixed(5)}</td><td>${s.test.toFixed(5)}</td><td>${s.ms.toFixed(3)}</td><td>${n===d.winner?'选中':s.accept?'通过':'未通过'}</td></tr>`).join('');
  return confirmation(d.innovation)+`<div class="row"><h2>公开演示 · 阈值选择</h2><label>示例容差　<select id="margin">${choices.map(v=>`<option ${v===d.margin?'selected':''} value="${v}">${v}</option>`).join('')}</select></label></div>
    <div class="note good">演示选择：<b id="winner">${methods[d.winner]}</b>　改变容差只重算页面中的合成示例，不重新训练。</div>
    <div class="tablewrap"><table><thead><tr><th>方案</th><th>示例验证值</th><th>示例测试值</th><th>示例耗时</th><th>筛选</th></tr></thead><tbody>${rows}</tbody></table></div>
    <div class="section"><p>所有数字均为固定演示值，用于检查排序、选中态和报告导出；不能外推到真实实验、模型性能或专利性。</p></div>`;
}
function trace(d,failedOnly=false){
  const header=`<div class="row trace-head"><span class="tiny">${d.mode==='demo'?'历史记录':'本次联网'} · ${d.raw} 条返回</span>
    <div class="seg"><button data-trace="all">全部 ${d.trace.length}</button><button data-trace="failed">失败 ${d.failures}</button></div></div>`;
  const backups=new Set(d.trace.map(t=>t.fallback).filter(Boolean));
  const rows=d.trace.map((t,i)=>{
    const backup=t.fallback&&d.trace.find(r=>r.id===t.fallback);
    const recheck=t.error&&patentQuery(t)&&!backups.has(t.id)&&d.mode==='live'&&!portable&&!state.companion&&!state.offline;
    return `<div class="item trace-row"><div class="row"><h3>${esc(t.id)} · ${sources[t.source]}</h3><span class="${t.error?'warn':'accent'}">${esc(t.error||t.count+' 条')}</span></div><div>${esc(t.reason)}</div><div class="query">${esc(t.query)}</div>
      ${t.firstError?`<div class="tiny">首次 ${esc(t.firstError)} · ${t.error?'重试仍失败':'重试成功'}</div>`:''}
      ${backup?`<div class="tiny">${esc(backup.id)} · ${sources[backup.source]} 补查：${esc(backup.error||backup.count+' 条')}</div>`:''}
      ${recheck?`<div class="links"><button class="outline" data-recheck="${i}">${ico('RotateCcw')}单独补查专利</button><span class="tiny">Semantic Scholar · Europe PMC · 不调用模型</span></div>`:''}</div>`;
  });
  dialog('查询明细',header+rows.join('')+
    (d.mode==='live'?`<div id="traceEvents"><h2>运行记录</h2>${eventLog(d.events)}</div>`:'')+'<p id="noFailures" class="empty" hidden>没有失败的查询。</p>');
  function filter(failed){
    document.querySelectorAll('[data-trace]').forEach(b=>{
      const on=(b.dataset.trace==='failed')===failed;
      b.setAttribute('aria-pressed',on);b.classList.toggle('on',on);
    });
    document.querySelectorAll('.trace-row').forEach((r,i)=>r.hidden=failed&&!d.trace[i].error);
    if($('#traceEvents'))$('#traceEvents').hidden=failed;
    $('#noFailures').hidden=!failed||!!d.failures;
  }
  document.querySelectorAll('[data-trace]').forEach(b=>b.onclick=()=>filter(b.dataset.trace==='failed'));
  document.querySelectorAll('[data-recheck]').forEach(b=>b.onclick=()=>{
    const t=d.trace[+b.dataset.recheck];
    $('#modal').close();
    $('#deep').click();
    document.dispatchEvent(new CustomEvent('investigate',{detail:{topic:t.query,onlyPatents:true}}));
  });
  filter(failedOnly);
}
function eventLog(events){
  return events.slice().reverse().map(e=>`<div class="item"><h3 class="${e.warn?'warn':''}">${esc(e.title)}</h3><div class="tiny">${esc(e.detail)}</div></div>`).join('');
}
function side(d){
  const fail=d.failures>0;
  const events=d.mode==='demo'?d.events:[
    {title:'识别课题',detail:d.keywords},
    {title:'论文检索',detail:`${d.papers.length} 个去重题名，含候选反查。`},
    {title:'候选生成',detail:`${d.origin} · ${d.ideas.length} 条思路。`},
    {title:'专利反查',detail:`自动返回 ${d.patents.length} 条专利线索。`,warn:d.trace.some(t=>patentQuery(t)&&t.error)},
    {title:'整理报告',detail:`共 ${d.trace.length} 次查询，${d.failures} 次失败。`,warn:fail}];
  $('#side').innerHTML=`<div class="row sidehead"><h2>${ico('Activity')}${d.mode==='demo'?'演示 · ':''}执行记录</h2>${fail?`<button class="link warn" id="showFailures" title="只看失败查询">${ico('TriangleAlert')}${d.failures} 次失败${ico('ChevronRight')}</button>`:`<span class="label">${ico('CircleCheck')}已完成</span>`}</div>
    <div class="coverage"><div class="row tiny"><span>查询成功 ${d.trace.length-d.failures} / ${d.trace.length}</span><span>${fail?'检索不完整':'请求已完成'}</span></div>
      <div class="coverage-line">${d.trace.map(t=>`<i class="${t.error?'miss':''}" title="${esc(t.id)} · ${sources[t.source]} · ${esc(t.error||t.count+' 条')}"></i>`).join('')}</div></div>
    <ol class="steps">${events.map(e=>`<li><div class="node ${e.warn?'warn':''}">${ico(e.warn?'CircleAlert':'Check')}</div><div><h3>${esc(e.title)}</h3><p>${esc(e.detail)}</p></div></li>`).join('')}</ol>
    <button class="outline" id="showTrace">查询明细 · ${d.trace.length} 次${ico('ChevronRight')}</button>`;
  $('#showTrace').onclick=()=>trace(d);
  if(fail)$('#showFailures').onclick=()=>trace(d,true);
}
function render(d,tab='overview',kind=''){
  state.data=d; state.tab=tab;
  const demo=d.mode==='demo';
  const href=demo?`/api/demo/report?margin=${d.margin}`:`/api/jobs/${state.job}/report`;
  $('#heading').innerHTML=`<div><h1>${demo?'研究 Agent 公开演示':esc(d.topic)}</h1><div class="subline"><span class="label">${ico(demo?'Database':'Globe2')}${demo?'公开演示':'联网结果'}</span><span>${ico('Clock3')}${demo?'合成示例':stamp(d.utc)}</span><span>${esc(d.origin)}</span></div></div>
    <a id="download" class="button" title="下载 Markdown 报告" aria-label="下载报告" href="${href}" download>${ico('Download')}<span>下载报告</span></a>`;
  if(state.offline)$('#download').remove();
  const tabs=[['overview','Layers3','研究概览'],['papers','BookOpen','相关题录',d.papers.length+d.patents.length],['ideas','Lightbulb','创新与查新',d.ideas.length]];
  if(demo)tabs.push(['stats','FlaskConical','实验对照']);
  $('#tabs').innerHTML=tabs.map(([id,icon,title,n])=>`<button data-tab="${id}" aria-pressed="${tab===id}" class="${tab===id?'on':''}">${ico(icon)}${title}${n!==undefined?`<small>${n}</small>`:''}</button>`).join('');
  $('#metrics').innerHTML=tab==='overview'?metrics(d):'';
  if(tab==='papers') paperList(d,kind);
  else $('#content').innerHTML=tab==='ideas'?ideas(d):tab==='stats'?experiments(d):overview(d);
  side(d);
  if($('#margin'))$('#margin').onchange=e=>loadDemo(+e.target.value,'stats').catch(error);
  if(state.offline&&$('#margin'))$('#margin').disabled=true;
}
$('#layout').onclick=e=>{
  const btn=e.target.closest('button');
  if(!btn)return;
  const go=btn.dataset.go;
  if(btn.dataset.original!==undefined){openReview(+btn.dataset.original);return;}
  if(btn.dataset.innovation!==undefined){openReview(+btn.dataset.innovation,true);return;}
  if(btn.id==='innovationExample'){showInnovationExample().catch(error);return;}
  if(btn.dataset.level){
    render(state.data,'papers');
    $('#level').value=btn.dataset.level;$('#level').onchange();$('#level').focus();return;
  }
  if(btn.dataset.evidence){
    const d=state.data,r=d.papers.concat(d.patents).find(x=>x.ref===btn.dataset.evidence);
    if(r){dialog('题录证据 · '+r.ref,entry(r));if($('#body details'))$('#body details').open=true;}
    return;
  }
  if(btn.dataset.investigate!==undefined){
    const d=state.data,idea=d.ideas[Number(btn.dataset.investigate)];
    $('#deep').click();
    document.dispatchEvent(new CustomEvent('investigate',{detail:{topic:d.keywords||d.topic,idea:idea.query}}));
    return;
  }
  if(go==='trace')return trace(state.data,true);
  if(btn.dataset.method)return methodDetails(state.data,btn.dataset.method);
  const tab=btn.dataset.tab||(go==='patents'?'papers':go)||({toStats:'stats',toIdeas:'ideas',toPapers:'papers'})[btn.id];
  if(tab){
    render(state.data,tab,go==='papers'||go==='patents'?go:'');
    $('#tabs .on').focus({preventScroll:true});
    if($('#tabs').getBoundingClientRect().top<0)$('#tabs').scrollIntoView({block:'start'});
  }
  if(btn.dataset.metric){
    state.metric=btn.dataset.metric;
    $('.figures').outerHTML=chart(state.data);
    $('.figures .on').focus({preventScroll:true});
  }
  if(btn.dataset.review){
    const key=btn.dataset.review;
    document.querySelectorAll('[data-review]').forEach(b=>{
      b.classList.toggle('on',b===btn);b.setAttribute('aria-pressed',b===btn);
    });
    document.querySelectorAll('.comparison').forEach(el=>el.hidden=key!=='全部'&&el.dataset.status!==key);
  }
};

function mode(value){
  if(state.mode==='live')state.draft=$('#topic').value;
  $('main').classList.remove('draft');
  state.mode=value;
  const demo=value==='demo';
  $('#demo').setAttribute('aria-pressed',demo);
  $('#live').setAttribute('aria-pressed',!demo);
  $('#topic').readOnly=demo;
  $('#topicField').hidden=demo;
  $('.study').classList.toggle('replay',demo);
  $('#metrics').replaceChildren();
  $('#topic').value=demo?'研究 Agent 公开演示':state.draft;
  $('#run').innerHTML=demo?`${ico('RotateCcw')}<span>重新回放</span>`:`开始研究${ico('ArrowRight')}`;
  $('#run').title=demo?'重新回放':'开始研究';
  $('#run').setAttribute('aria-label',$('#run').title);
  $('#run').disabled=!!state.offline||(!demo&&!!state.active);
  error(null);
}
async function loadDemo(margin=.01,tab='overview'){
  const token=++state.token;
  mode('demo');
  const d=await api(margin===.01?'/sample.json':'/api/demo?margin='+margin);
  if(token===state.token)render(d,tab);
}
const plan=[
  ['识别课题','提取关键术语或读取公开仓库简介。'],
  ['检索论文','交叉检索 Crossref 和 arXiv，合并重复题名。'],
  ['提出候选思路','列出假设、反例和验证方案。'],
  ['反查论文与专利','逐项核对检索结果，单独记录失败请求。'],
  ['整理报告','汇总题录、候选思路和证据缺口。']
];
function researchPlan(step=0){
  return `<div class="row sidehead"><h2>${ico('Compass')}研究计划</h2><span class="tiny">${step?`第 ${step} / ${plan.length} 步`:`共 ${plan.length} 步`}</span></div>
    <ol class="steps plan">${plan.map(([title,detail],i)=>`<li ${i+1===step?'aria-current="step"':''}>
      <div class="node ${i+1<step?'':'pending'}">${i+1<step?ico('Check'):i+1}</div><div><h3>${title}</h3><p>${detail}</p></div></li>`).join('')}</ol>`;
}
const examples=[
  ['Network','研究方向','graph neural networks'],
  ['FileText','论文题名','Delving into Muon and Beyond: Deep Analysis and Extensions'],
  ['Layers3','GitHub 公开仓库','https://github.com/marcotchen/BeyondMuon']
];
function analysisMode(){
  const model=state.model.enabled;
  const mode=$('#analysisMode');
  mode.disabled=!!state.companion||!!state.offline;
  mode.title=mode.disabled?'仅使用本地规则':'调整分析方式';
  mode.setAttribute('aria-haspopup',mode.disabled?'false':'dialog');
  mode.innerHTML=mode.disabled?`${ico('ShieldCheck')}<span>本地规则</span>`:
    `${ico('Settings2')}<span>${model?'模型分析 · '+esc(state.model.name):'本地规则 · 不调用模型'}</span>${ico('ChevronDown')}`;
  $('#privacy').textContent='关键词将发送至公开检索源。'+(model?'模型服务还会收到课题和最多 8 条题录片段，可能收费。':'')+'请勿输入隐私或未公开的资料。';
}
function fresh(){
  ++state.token;
  mode('live');
  if(state.active)return watch(state.active);
  $('main').classList.add('draft');
  $('#heading').innerHTML='<h1>新建研究</h1>';
  $('#tabs').innerHTML='';
  $('#content').innerHTML=`<div class="privacy tiny">${ico('ShieldCheck')}<span id="privacy"></span></div>
    <h2>示例课题</h2>${examples.map(([icon,type,value])=>`<button class="sample" title="填入${type}">
      ${ico(icon)}<span><small>${type}</small><strong>${esc(value.replace('https://github.com/',''))}</strong></span>${ico('ArrowRight')}</button>`).join('')}`;
  document.querySelectorAll('.sample').forEach((el,i)=>el.onclick=()=>{
    error(null);$('#topic').value=examples[i][2];$('#topic').focus();
  });
  analysisMode();
  $('#side').innerHTML=researchPlan();
  $('#topic').focus();
}
$('#demo').onclick=()=>loadDemo().catch(error);
$('#live').onclick=()=>fresh()?.catch(error);
async function watch(id){
  const token=++state.token;
  state.job=id;
  state.data=null;
  $('main').classList.remove('draft');
  for(const id of ['heading','tabs','metrics','content','side'])$('#'+id).replaceChildren();
  for(;;){
    const job=await api('/api/jobs/'+id);
    if(token!==state.token)return;
    if(job.status!=='running'&&state.active===id)state.active=null;
    $('#run').disabled=!!state.active;
    if(job.status==='done')return render(job.result);
    const working=job.status==='running';
    if(working){state.active=id;$('#run').disabled=true;}
    const step=job.events.at(-1)?.step||1;
    if(!working||!$('#cancel')){
      $('#heading').innerHTML=`<div><h1>${esc(job.topic)}</h1><div class="subline"><span role="status">${statuses[job.status]}</span><span>${stamp(job.created)}</span></div></div>
         ${working?`<button class="outline" id="cancel">${ico('Square')}取消任务</button>`:''}`;
    }
    $('#content').innerHTML=`<div class="row"><h2>执行记录</h2>${working?`<span class="label">${step} / ${plan.length} · ${plan[step-1][0]}</span>`:''}</div>
      ${working?`<div class="load"><div style="width:${step*100/plan.length}%"></div></div>`:''}${eventLog(job.events)}`;
    $('#side').innerHTML=working?researchPlan(step):`<h2>任务状态</h2><p class="section">${esc(job.error||'已停止后续检索，未生成报告。')}</p>`;
    if(!working)return;
    $('#cancel').onclick=async()=>{
      try{await api('/api/jobs/'+id+'/cancel',{});if(state.token===token)await watch(id);}catch(e){error(e);}
    };
    await new Promise(resolve=>setTimeout(resolve,700));
    if(token!==state.token)return;
  }
}
$('#search').onsubmit=async e=>{
  e.preventDefault();error(null);
  if(state.offline)return;
  try{
    if(state.mode==='demo')return await loadDemo();
    $('#run').disabled=true;
    const job=await api('/api/jobs',{topic:$('#topic').value,model:state.model});
    state.active=job.id;
    if(state.mode==='live')await watch(job.id);
  }catch(err){$('#run').disabled=!!state.offline;error(err);}
};
$('#history').onclick=async()=>{
  try{
    const rows=await api('/api/jobs');
    state.active=rows.find(r=>r.status==='running')?.id;
    dialog('任务历史',`<p class="tiny">本次服务 · 最近 12 次联网研究</p>`+
      (rows.map((r,i)=>`<button class="history job" data-index="${i}"><b>${esc(r.topic)}</b><span>${stamp(r.created)} · ${statuses[r.status]}</span></button>`).join('')||'<p class="empty">暂无联网任务</p>'));
    document.querySelectorAll('.job').forEach(el=>el.onclick=()=>{
      const job=rows[+el.dataset.index];$('#modal').close();openJob(job);
    });
  }catch(e){error(e);}
};
function openJob(job){
  mode('live');$('#topic').value=job.topic;
  document.dispatchEvent(new Event('openstudy'));
  watch(job.id).catch(error);
}
function useModel(model,remember=!!model?.savedId){
  state.model=model||{};
  state.remember=remember;
  $('#settings').classList.remove('warn');
  const active=!!state.model.enabled;
  $('#settings span').textContent=active?'模型已启用':'模型设置';
  $('#settings').classList.toggle('accent',active);
  $('#settings').title='模型设置'+(state.model.savedId?' · 已加密保存':'');
  if($('#privacy'))analysisMode();
  document.dispatchEvent(new Event('modelchange'));
}
function modelDialog(base){
  const saved=base.saved, hasProfile=!!(saved||base.savedError);
  const stale=state.model.savedId&&state.model.savedId!==saved?.savedId;
  const m=stale||!state.model.endpoint?saved||base:state.model;
  let temporary=m.key||'';
  dialog('模型设置',`<div class="model-form">
    <label class="model-switch"><span>联网研究使用模型分析</span><input id="enable" type="checkbox" ${m.enabled?'checked':''}></label>
    <p class="tiny">联网时会把课题和最多 8 条题录片段发给模型服务，可能产生费用。离线演示不调用模型。</p>
    <label>接口地址<input class="entry" id="endpoint" value="${esc(m.endpoint)}" autocomplete="off" spellcheck="false" maxlength="2048"></label>
    <label>模型名称<input class="entry" id="modelName" value="${esc(m.name)}" autocomplete="off" spellcheck="false" maxlength="128"></label>
    <label><span class="row">API Key <span id="keyStatus" class="label" role="status"></span></span>
      <input type="password" autocomplete="off" spellcheck="false" class="entry" id="key" maxlength="2048"></label>
    <div class="keep-key"><label><input id="remember" type="checkbox" ${(m===saved||state.remember&&!stale)?'checked':''} ${base.canSave?'':'disabled'}> 保存到本机</label>
      <p id="scope" class="tiny"></p></div>
    <p class="warn" id="modelError" role="alert">${esc(base.savedError)}</p>
    <div id="confirm" hidden>删除本机保存的密钥和模型设置？已发出的请求不受影响。
      <div class="links"><button class="danger outline" id="confirmForget">确认删除</button><button id="keep">取消</button></div></div>
    <div class="actions"><button id="forget" class="danger" ${hasProfile?'':'hidden'}>${ico('KeyRound')}删除本机设置</button>
      <button id="resetModel" title="恢复默认接口，仅本页生效" aria-label="恢复默认">${ico('RotateCcw')}</button>
      <button id="save" class="primary"></button></div></div>`);
  const keep=$('#remember'), field=$('#key'), url=$('#endpoint'), msg=$('#modelError');
  const matches=()=>saved&&saved.endpoint===url.value.trim();
  function refresh(){
    const env=base.hasKey&&url.value.trim()===base.endpoint, reuse=matches();
    $('#keyStatus').innerHTML=field.value?'':temporary?'本页已填写':reuse?`${ico('ShieldCheck')}已加密保存`:env?'已配置环境密钥':'';
    field.placeholder=temporary||reuse?'留空沿用，输入新密钥可更换':env?'留空使用环境密钥':saved?'接口已变更，请输入新密钥':'输入 API Key';
    $('#scope').textContent=!base.canSave?(base.canSave===undefined?'旧版服务仅支持临时使用，请打开新版工作台。':'当前系统不支持 Windows 加密，仅本页有效。'):
      keep.checked?'当前 Windows 账户加密保存密钥、接口和启用状态；重开后自动恢复。':
      hasProfile?'更改仅本页有效，不会删除本机已保存的设置。':'仅本页有效。共享电脑请勿保存。';
    $('#save').innerHTML=ico('Check')+(keep.checked?'保存并应用':'应用设置');
  }
  refresh();
  keep.onchange=field.oninput=refresh;
  url.oninput=()=>{temporary='';field.value='';refresh();};
  $('#resetModel').onclick=()=>{
    $('#enable').checked=keep.checked=false;url.value=base.endpoint;$('#modelName').value=base.name;
    temporary='';field.value='';msg.textContent='';refresh();
  };
  function confirmRemove(show){
    $('#confirm').hidden=!show;$('.actions').hidden=show;
    $(show?'#keep':'#forget').focus();
  }
  $('#forget').onclick=()=>confirmRemove(true);
  $('#keep').onclick=()=>confirmRemove(false);
  async function finish(model,action){
    const modal=$('#modal'), form=$('.model-form');
    form.inert=true;
    try{
      if(action){
        const next=await api('/api/settings/'+action,{model});
        if(next.savedError)throw Error(next.savedError);
        model=next.saved;
      }
      field.value='';temporary='';useModel(model,action==='save');
      if(form.isConnected)modal.close();
    }catch(e){
      form.inert=false;msg.textContent=e.message;
      if(!form.isConnected)error(e);
    }
  }
  $('#confirmForget').onclick=()=>finish({},'clear');
  $('#save').onclick=()=>{
    const enabled=$('#enable').checked,endpoint=url.value.trim(),name=$('#modelName').value.trim();
    const key=field.value.trim()||temporary, reuse=!key&&matches();
    const env=endpoint===base.endpoint&&base.hasKey,local=/^https?:\/\/(127\.0\.0\.1|localhost|\[::1\])[:/]/.test(endpoint);
    if((enabled||keep.checked)&&(!endpoint||!name||(!key&&!reuse&&(keep.checked||!(env||local))))){
      msg.textContent='请填写接口、模型名和对应的 API Key。';return;
    }
    const model={enabled,endpoint,name};
    if(reuse)model.savedId=saved.savedId;
    else if(key&&(enabled||keep.checked))model.key=key;
    finish(model,keep.checked?'save':null);
  };
}
$('#settings').onclick=async()=>{
  try{modelDialog(await api('/api/settings'));}catch(e){error(e);}
};
$('#analysisMode').onclick=()=>$('#settings').click();
$('#modal').onclose=()=>{$('#body').replaceChildren();};
$('#exit').onclick=()=>{
  dialog('关闭本机服务？','<p>未导出的历史和运行中的任务将被清除。已下载的报告不受影响。</p><div class="links"><button class="outline" id="stop">关闭服务</button></div>');
  $('#stop').onclick=async()=>{
    try{++state.token;await api('/api/exit',{});state.model={};$('#modal').close();document.body.innerHTML='<main class="wrap"><h2 class="empty">服务已关闭</h2></main>';}
    catch(e){$('#modal').close();error(e);}
  };
};
async function init(){
  if(portable){
    disconnected();
    $('#notice').hidden=true;
    return loadDemo();
  }
  try{
    const health=await api('/api/health');
    if(health.app!=='BeyondMuon'||typeof health.companion!=='boolean')throw Error('服务版本不匹配');
    state.companion=health.companion;
    state.originals=health.originals===true&&!state.companion;
    state.innovation=state.originals&&health.innovation===true;
    state.batch=state.innovation&&health.batch===true;
    state.mechanism=state.innovation&&health.mechanism===true;
    state.version=health.version||'9.3';
    $('#settings').hidden=$('#exit').hidden=state.companion;
    if(!state.companion){
      const settings=await api('/api/settings');
      useModel(settings.saved);
      if(settings.savedError)$('#settings').classList.add('warn');
    }
  }catch(e){disconnected();}
  await loadDemo();
  if(state.offline)return;
  const rows=await api('/api/jobs');
  state.active=rows.find(r=>r.status==='running')?.id;
  if(state.active)$('#history span').textContent='任务进行中';
  const key=new URLSearchParams(location.search).get('job');
  if(!key&&state.innovation&&new URLSearchParams(location.search).get('example')==='1')await showInnovationExample();
  if(key&&state.mode==='demo'){
    const job=rows.find(r=>r.id===key&&r.status==='done');
    if(job){
      mode('live');$('#topic').value=job.topic;await watch(job.id);
      const n=Number(new URLSearchParams(location.search).get('review'));
      if(state.originals&&Number.isInteger(n)&&state.data?.ideas[n-1]?.screen)
        await openReview(n-1,state.innovation&&new URLSearchParams(location.search).get('analysis')==='1');
    }
    else error(Error('任务已过期或尚未完成，请查看任务历史。'));
  }
}
const ready=init().catch(error);

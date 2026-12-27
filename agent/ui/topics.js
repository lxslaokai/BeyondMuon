'use strict';

function showPages(paper){
  dialog('本机文本 · '+paper.venue,`<div class="field">${ico('Search')}<input id="pageFind" aria-label="本机文本查找" placeholder="检索已提取的页面" maxlength="120"></div><section id="pageHits"></section>`);
  const input=$('#pageFind'),hits=$('#pageHits');
  input.oninput=()=>{
    const term=input.value.trim().toLowerCase();
    const rows=paper.textPages.filter(r=>r.text.toLowerCase().includes(term));
    hits.innerHTML=`<p class="ev-caption">${rows.length} 页匹配 · 文本提取不含图像识别</p>`+rows.map(r=>{
      const offset=r.text.toLowerCase().indexOf(term), end=offset+term.length;
      const escaped=esc(r.text.slice(0,offset))+(term?`<mark>${esc(r.text.slice(offset,end))}</mark>`:'')+esc(r.text.slice(end));
      return `<details class="ev-parts" ${rows.length===1?'open':''}><summary>${ico('ChevronDown')}第 ${r.page} 页 · ${esc(r.headings.join(' · ')||r.text.slice(Math.max(0,offset-20),offset+48))}</summary><p class="ev-piece">${escaped}</p></details>`;
    }).join('');
  };
  input.oninput();input.focus();
}

function createTopics(onRead){
  const names={...sources,openalex:'OpenAlex',semantic:'Semantic Scholar',pmc:'Europe PMC',epmc:'Europe PMC 专利'};
  const states={baseline:'基线',known:'已收录',revised:'版本更新',new:'首次收录'};
  const directions={references:'参考文献',citations:'引用论文',patents:'引用专利'};
  const trail=[];
  const el=document.createElement('section');el.id='topicSpace';
  const get=selector=>el.querySelector(selector);
  let result=null, busy=false, chosen=new Set(), filter='all', level='';
  const examples=[['图神经网络','graph neural networks','neighbor sampling'],['多模态抑郁识别','multimodal depression detection','missing modality'],['Muon 优化器','Muon optimizer','Newton Schulz']];
  el.innerHTML=`<form id="topicForm">
    <label>研究课题<div class="field">${ico('Search')}<input required minlength="2" maxlength="160" id="topicQuery" placeholder="论文题名或公开关键词" autocomplete="off"></div></label>
    <label>创新点反查 <span>选填</span><div class="field">${ico('Lightbulb')}<input id="topicClaim" maxlength="160" placeholder="技术特征，例如 neighbor sampling" autocomplete="off"></div></label>
    <label>排序<select id="topicOrder"><option value="relevance">相关优先</option><option value="recent">近期优先</option></select></label>
    <div class="search-actions"><button id="topicSearch" class="primary">${ico('Search')}开始检索</button>
    <button id="onlyPatents" class="outline">${ico('ScanSearch')}只查专利</button></div></form>
    <div class="desk-info"><span>${ico('ShieldCheck')} 关键词会发送至公开检索库，不调用付费模型</span><span id="topicStatus" role="status"></span></div>
    <div class="topic-body"><div id="topicResults"></div><aside id="topicRail"><h2>${ico('Clock3')}我的追踪</h2><div id="topicSaved"></div>
    <h2>${ico('Compass')}示例课题</h2>${examples.map(([title,q],i)=>`<button data-case="${i}"><span>${title}<small>${q}</small></span>${ico('ArrowRight')}</button>`).join('')}</aside></div>`;
  const query=get('#topicQuery'),claim=get('#topicClaim'),order=get('#topicOrder'),box=get('#topicResults'),status=get('#topicStatus');
  function set({topic,idea,recent}){
    query.value=topic.slice(0,160);claim.value=(idea||'').slice(0,160);order.value=recent?'recent':'relevance';
    query.focus();
  }
  function recheck(topic){
    if(busy){status.textContent='已有检索在运行，请稍后再补查。';return;}
    set({topic});box.replaceChildren();search(0,true);
  }
  async function sync(){
    const list=get('#topicSaved');
    try{
      const saved=await api('/api/topics/list');
      list.innerHTML=saved.map(r=>`<button data-tracked="${esc(r.key)}"><span>${esc(r.topic)}<small>${esc(r.idea||'全部相关工作')}</small>
        <small>${r.paused?'已暂停':'每日复查'} · ${esc(stamp(r.runs[0].at))} · ${r.runs[0].count} 条</small></span>${ico('ChevronRight')}</button>`).join('')||'<p class="ev-caption">暂无追踪课题</p>';
    }catch{list.textContent='本机追踪记录不可用。';}
  }
  function empty(){
    box.innerHTML=`<div class="topic-intro"><div class="topic-line"><h2>${ico('LibraryBig')}检索范围</h2><button class="link" data-example>${ico('Layers3')}对读与反查示例 ${ico('ArrowRight')}</button></div>
      ${[['论文与预印本','Crossref · arXiv · OpenAlex · Semantic Scholar · Europe PMC'],['专利反查','Semantic Scholar · Europe PMC　／　Google Patents 手动复查'],['本机文献','PDF 文本 · 页码定位 · 章节摘录']].map(([label,value],i)=>`<div class="scope-line">${ico(['BookOpen','ScanSearch','FileText'][i])}<div><b>${label}</b><p>${value}</p></div>${i===2?`<button class="link" id="topicPDF">导入 PDF ${ico('ArrowRight')}</button>`:''}</div>`).join('')}</div>`;
  }
  function inspectPatent(data){
    dialog(data.code+' · 权利要求',`<div class="lens-editor"><p class="ev-caption">Semantic Scholar 索引文本 · ${esc(stamp(data.at))} · 须核对原始公报</p>
      <textarea id="patentText" rows="13" aria-label="权项文本" readonly></textarea>
      <div class="links"><button class="outline" id="copyClaims">${ico('FileText')}复制权项</button>
      <button class="primary" id="archivePatent">${ico('NotebookPen')}存入创新档案</button>
      ${external(data.url,'索引记录')} ${external('https://patents.google.com/patent/'+encodeURIComponent(data.code),'Google Patents 复查')}</div></div>`);
    const area=$('#patentText'),btn=$('#copyClaims');area.value=data.claims;
    $('#archivePatent').onclick=()=>Cases.add(result.idea||result.topic,data.code+' · 索引权项，待核公报',
      [data.at,data.url,data.claims].join('\n'));
    btn.onclick=async()=>{
      area.select();
      try{await navigator.clipboard.writeText(area.value);btn.textContent='已复制';}
      catch{btn.textContent='已选中，请手动复制';}
    };
  }
  function tools(r,i){
    if(r.kind==='patent')return `<div class="topic-tools"><b>${esc(r.id.slice(4))}</b>
      ${r.sources.includes('s2pat')?`<button class="link" data-claims="${i}" title="仅发送公开号至 Semantic Scholar">${ico('FileText')}查看权项</button>`:''}
      ${external('https://patents.google.com/patent/'+encodeURIComponent(r.id.slice(4)),'Google Patents 复查')}</div>`;
    if(!r.aliases.some(a=>/^(doi:|s2:|arxiv:|MED:)/.test(a)))return '';
    return `<div class="topic-tools">${ico('Network')}${Object.entries(directions).map(([key,label])=>`<button class="link" data-direction="${key}" data-index="${i}" title="仅发送公开论文编号至 Semantic Scholar">${label}</button>`).join('')}</div>`;
  }
  function show(){
    const d=result, errors=d.trace.filter(t=>t.error),rows=d.rows;
    const count=kind=>rows.filter(r=>r.kind===kind).length;
    const patentCalls=d.trace.filter(t=>['patents','epmc','s2pat'].includes(t.source));
    const patentState=!patentCalls.length?'未查':patentCalls.every(t=>t.error)?'未查成':
      patentCalls.some(t=>t.error)?count('patent')+'（部分）':count('patent');
    const matches=rows.filter(r=>r.matches.length>0).length;
    const refs=d.direction?[]:rows.flatMap((r,i)=>r.links.map(id=>[i,rows.findIndex(x=>x.id===id)])).filter(([,j])=>j>=0);
    const line=(r,i)=>`<article class="topic-row" id="hit${i}">
      ${r.kind==='paper'?`<input type="checkbox" aria-label="选择第 ${i+1} 条" data-pick="${i}" ${chosen.has(i)?'checked':''}>`:ico('ScanSearch')}
      <div><div class="ev-caption">${d.direction&&!i?'起点论文':i+1} · ${r.sources.map(s=>esc(names[s])).join(' / ')} · ${esc(r.published||'日期不详')}${r.version?' · v'+r.version:''} ${esc(states[r.change]||'')}</div>
      <h3>${external(r.url,r.title)}</h3>
      ${relevanceLine(r)}
      <p class="topic-words">${d.idea?'课题：'+esc(r.topicMatches?.join(' · ')||'未匹配')+'　技术：':'命中：'}${esc(r.matches.join(' · ')||'未匹配')} · ${r.kind==='patent'?'专利线索':r.abstract?'有摘要':'仅题录'}</p>
      ${r.abstract?`<details><summary>查看摘要</summary><p>${esc(r.abstract)}</p></details>`:''}${tools(r,i)}</div></article>`;
    let html=`<div class="topic-line"><h2>${esc(d.topic)}</h2><div class="topic-buttons">
      ${d.direction?`<button id="linkBack">${ico('ChevronLeft')}返回上一级</button>`:d.key?`<button id="topicRefresh" title="立即复查" aria-label="立即复查">${ico('RotateCcw')}</button><button id="topicPause">${d.paused?'恢复追踪':'暂停追踪'}</button>`:d.page===1&&!d.onlyPatents?`<button id="topicFollow">${ico('Clock3')}追踪课题</button>`:''}
      <button id="topicExport" aria-label="导出查新记录" title="导出查新记录">${ico('Download')}</button></div></div>
      <p class="ev-caption">${d.onlyPatents?'专利检索 · ':''}${d.idea?'反查：'+esc(d.idea)+' · ':''}${esc(stamp(d.at))} · ${d.direction?'单次取前 15 条':(d.recent?'本页近期优先':'相关优先')+' · 第 '+d.page+' 页'}</p>
      ${d.direction?`<p class="topic-route">${ico('Network')}${directions[d.direction]} · ${d.status==='failed'?'未查成':(rows.length-1)+' 条'}　${esc(rows[0].title)}</p>`:''}
      ${patentCalls.length?`<div class="topic-tools topic-sources">${patentCalls.map(t=>`<span class="${t.error?'warn':''}">${esc(names[t.source])} · ${esc(t.error||t.count+' 条')}</span>`).join('')}
      ${!d.direction?external('https://patents.google.com/?q='+encodeURIComponent(patentCalls[0].query),'手动复查 Google Patents'):''}</div>`:''}
      <details class="topic-trace"><summary>${d.trace.length-errors.length}/${d.trace.length} 路响应正常${errors.length?' · '+esc([...new Set(errors.map(t=>t.error))].join('，')):''}</summary>
      ${d.trace.map(t=>`<div><b>${esc(names[t.source])}</b> ${external(t.url,t.query)} <span class="${t.error?'warn':''}">${esc(t.error||t.count+' 条')}${t.future?' · 排除未来日期 '+t.future+' 条':''}</span></div>`).join('')}</details>
      ${d.fallback?`<p class="warn">本轮没有可用记录。以下保留 ${esc(stamp(d.fallback))} 的历史结果。</p>`:''}
      ${d.runs?`<details class="topic-trace"><summary>${d.paused?'已暂停':'追踪中'} · 最近 ${d.runs.length} 轮 · 本轮首次收录 ${d.runs[0].new}，版本更新 ${d.runs[0].revised}</summary>${d.runs.map(r=>`<p>${esc(stamp(r.at))} · ${esc(({ok:'正常',partial:'部分失败',failed:'失败'})[r.status])} · ${r.count} 条 · 首次收录 ${r.new} · 更新 ${r.revised}</p>`).join('')}</details>`:''}
      ${refs.length?`<details class="topic-trace"><summary>${ico('Network')} 本页引用关系 ${refs.length} 组</summary>${refs.map(([i,j])=>`<p>第 ${i+1} 条引用第 ${j+1} 条 · ${esc(rows[j].title)}</p>`).join('')}</details>`:''}
      <div class="topic-line topic-filter"><div class="seg" style="flex-wrap:wrap">${(d.onlyPatents?[['all','专利',patentState],['match','命中',matches]]:[['all','全部',rows.length],['match','命中',matches],['paper','论文',count('paper')],['patent','专利',patentState]]).map(([k,t,n])=>`<button class="${filter===k?'on':''}" data-view="${k}">${t} ${n}</button>`).join('')}</div>
      ${d.onlyPatents?'':`<button class="primary" id="topicRead" ${chosen.size?'':'disabled'}>${ico('BookOpen')}精读所选 <span>${chosen.size}/8</span></button>`}</div>`;
    const visible=rows.map((r,i)=>[r,i]).filter(([r])=>(filter==='all'||filter===r.kind||filter==='match'&&r.matches.length)&&(!level||r.relevance?.level===level));
    if(rows.some(r=>r.relevance))html+=`<div class="topic-tools topic-level">${levelSelect('topicLevel',level)}
      <span class="tiny" role="status">${visible.length} / ${rows.length} 条</span>
      ${level||filter!=='all'?`<button class="link" id="topicClear">${ico('RotateCcw')}清空筛选</button>`:''}</div>`;
    const selected=visible.map(([r,i])=>line(r,i)).join('');
    html+=selected||`<p class="scope-line">${filter==='patent'&&patentState==='未查成'?'专利接口均未成功，不能据此排除在先专利。':filter==='patent'&&!patentCalls.length?'本轮未请求专利来源。':d.status==='failed'?'检索源均未响应，请稍后重试。':'当前范围无候选，不能排除已有技术。'}</p>`;
    box.innerHTML=html+(d.direction?'':`<div class="topic-line topic-pages"><button id="topicPrev" class="outline" ${d.page<=1?'disabled':''}>${ico('ChevronLeft')}上一页</button><span>第 ${d.page} 页 · Europe PMC 仅首轮</span><button id="topicNext" class="outline" ${d.page>=10?'disabled':''}>下一页${ico('ChevronRight')}</button></div>`);
  }
  function download(){
    const d=result,escape=s=>String(s).replace(/[\r\n]+/g,' ').replace(/([\\`*_\[\]<>#!|])/g,'\\$1');
    const text=[`# 课题查新：${escape(d.topic)}`,d.at,`技术词：${escape(d.idea||'未指定')} · 第 ${d.page} 页`,
      d.direction?`起点：${escape(d.rows[0].title)} · ${directions[d.direction]} · ${d.status==='failed'?'未查成':(d.rows.length-1)+' 条'}`:d.onlyPatents?'仅检索专利':'',
      '检索线索不是全文审读或首创证明。首次收录不等于新发表。',d.fallback?'历史回退：'+d.fallback:'',
      '## 来源与失败',...d.trace.map(t=>`${names[t.source]} · ${t.error||t.count+' 条'} · ${escape(t.query)}\n\n${t.url}`),
      '## 候选',...d.rows.map((r,i)=>`### ${i+1}. ${escape(r.title)}\n\n${r.sources.join(', ')} · ${r.published} · ${states[r.change]||''} · ${r.kind} · ${r.abstract?'有片段':'仅题录'}\n\n${r.url}\n\n${r.relevance?escape(r.relevance.label+' · '+evidenceBasis(r))+'\n\n':''}命中词：${escape(r.matches.join('、'))}。页内引用：${escape(r.links.join('、'))}`)].join('\n\n');
    const a=document.createElement('a');a.href=URL.createObjectURL(new Blob(['\ufeff',text],{type:'text/markdown'}));a.download='课题查新-'+d.at.slice(0,10)+'.md';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),30000);
  }
  async function run(op,params){
    if(busy)return;busy=true;status.textContent=op==='claims'?'正在读取权项…':op==='links'?'正在查询引文…':'正在检索…';
    const locked=[...el.querySelectorAll('button:enabled,input:enabled,select:enabled')];locked.forEach(b=>b.disabled=true);
    try{
      const data=await api('/api/topics/'+op,{...params,confirmed:true});
      status.textContent='';
      if(op==='claims'){if(el.isConnected)inspectPatent(data);return;}
      if(op==='read'){onRead(data,result.idea);return;}
      if(op==='links'){
        trail.push({result,chosen,filter,level,scroll:window.scrollY});if(trail.length>8)trail.shift();
      }else trail.length=0;
      result=data;chosen=new Set();filter='all';level='';set(data);show();sync();
      window.scrollTo(0,0);
    }catch(e){status.textContent=e.message||'操作未完成';if(op==='claims'&&el.isConnected)dialog('权项未取回',`<p>${esc(status.textContent)}</p>`);}
    finally{busy=false;locked.forEach(b=>b.disabled=false);}
  }
  function search(page,only=false){
    const data=page?{topic:result.topic,idea:result.idea,recent:result.recent,page}:{topic:query.value.trim(),idea:claim.value.trim(),recent:order.value==='recent'};
    run((page?result.onlyPatents:only)?'patents':'search',data);
  }
  get('#topicForm').onsubmit=e=>{e.preventDefault();search(0,e.submitter?.id==='onlyPatents');};
  el.onchange=e=>{
    if(e.target.id==='topicLevel'){level=e.target.value;show();get('#topicLevel').focus({preventScroll:true});return;}
    const k=e.target.dataset.pick;if(k===undefined)return;
    if(e.target.checked&&chosen.size===8){e.target.checked=false;status.textContent='每组最多 8 篇';return;}
    if(e.target.checked)chosen.add(+k);else chosen.delete(+k);
    get('#topicRead span').textContent=chosen.size+'/8';get('#topicRead').disabled=!chosen.size;
  };
  el.onclick=e=>{
    const b=e.target.closest('button');if(!b||busy)return;
    if(b.dataset.case!==undefined){const [,topic,idea]=examples[+b.dataset.case];set({topic,idea});}
    if(b.dataset.view){filter=b.dataset.view;show();}
    if(b.id==='topicClear'){filter='all';level='';show();get('#topicLevel').focus({preventScroll:true});}
    if(b.dataset.tracked)run('open',{key:b.dataset.tracked});
    if(b.dataset.claims!==undefined)run('claims',{token:result.token,index:+b.dataset.claims});
    if(b.dataset.direction)run('links',{token:result.token,index:+b.dataset.index,direction:b.dataset.direction});
    if(b.id==='linkBack'&&trail.length){
      const prior=trail.pop();({result,chosen,filter,level}=prior);show();window.scrollTo(0,prior.scroll);
    }
    if(b.id==='topicPDF'){$('#toReading').click();$('#deepImport').click();}
    if(b.id==='topicPrev')search(result.page-1);
    if(b.id==='topicNext')search(result.page+1);
    if(b.id==='topicExport')download();
    if(b.id==='topicRefresh')run('refresh',{key:result.key});
    if(b.id==='topicPause')run('pause',{key:result.key,paused:!result.paused});
    if(b.id==='topicRead')run('read',{token:result.token,indices:[...chosen]});
    if(b.id==='topicFollow'){
      dialog('追踪这个课题？',`<p>${esc(result.topic)} · ${esc(result.idea||'相关工作')}</p><p class="ev-caption">检索词、题录和摘要将保存在本机。工作台服务运行时每满 24 小时向公开来源复查第一页，按近期优先排序。可暂停，不调用模型。</p><div class="links"><button class="primary" id="followConfirm">确认追踪</button><button id="followDismiss">取消</button></div>`);
      $('#followConfirm').onclick=()=>{$('#modal').close();run('follow',{token:result.token});};
      $('#followDismiss').onclick=()=>$('#modal').close();
    }
  };
  empty();return {el,set,sync,recheck};
}

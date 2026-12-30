import {draft,labels,markdown,review,scope,summary} from './review.mjs';

// Only confirmed reads leave the browser for a public service. Drafts stay in this tab.
const sessions=new WeakMap();
const mark=(text,pos,n)=>esc(text.slice(0,pos))+'<mark>'+esc(text.slice(pos,pos+n))+'</mark>'+esc(text.slice(pos+n));
const button=(id,icon,text,kind='link')=>`<button id="${id}" class="${kind}">${ico(icon)}${text}</button>`;

export async function openReview(data,job,index,analysis=false){
  const idea=data.ideas[index];
  if(!sessions.has(idea))sessions.set(idea,{terms:draft(idea),errors:{},filter:'',ref:'',query:'',
    ivTab:state.mechanism&&new URLSearchParams(location.search).get('mechanism')==='1'?'mechanism':'compare'});
  const s=sessions.get(idea),rows=scope(data,idea),failed=idea.screen.failed;
  if(!s.groups){try{s.groups=Lens.parse(s.terms);}catch{s.groups=[];}}
  dialog('原文复核',`<div id="reviewPanel"><p class="tiny" role="status">正在读取本机材料…</p></div>`);
  const root=$('#reviewPanel'),get=sel=>root.querySelector(sel);
  let busy=false,results,current,totals,witnesses=[],docs;
  try{docs=new Map((await api('/api/reading/originals?job='+job)).map(doc=>[doc.ref,doc]));}
  catch(e){root.textContent=e.message;return;}
  let innovation,batch;
  if(state.innovation){
    try{innovation=await import('./innovation-ui.mjs');}
    catch{analysis=false;}
  }
  if(state.batch&&innovation){
    try{batch=await import('./batch-ui.mjs');}catch{/* Keep single-reference review available. */}
  }
  if(!root.isConnected)return;
  for(const ref of docs.keys())delete s.errors[ref];
  function calculate(){
    results=rows.map(row=>review(row,docs.get(row.ref),s.groups));
    if(s.mechanism){
      const fingerprint=JSON.stringify([s.groups,results.filter(r=>r.doc).map(r=>[r.row.ref,r.doc.at,r.doc.digest,r.doc.code,r.doc.url])]);
      if(fingerprint!==s.mechanism.fingerprint)delete s.mechanism;
    }
    totals=summary(results,s.groups);
    if(!s.ref)s.ref=(totals.read[0]||results[0])?.row.ref||'';
    current=results.find(r=>r.row.ref===s.ref);
  }
  function begin(){
    calculate();
    root.innerHTML=`<section id="batchPanel" hidden></section><div id="reviewWorkspace"><div class="rv-top"><select id="reviewIdea" aria-label="选择创新思路">${data.ideas.map((v,i)=>
      `<option value="${i}" ${i===index?'selected':''}>思路 ${i+1}　${esc(v.title)}</option>`).join('')}</select>
      ${button('reviewEdit','SlidersHorizontal','技术词')}${innovation?button('innovationOpen','Lightbulb','创新与反证','outline'):''}
      ${button('reviewExport','Download','导出复核单','outline')}${batch?button('batchOpen','Layers3','批量读取','primary'):''}</div>
      ${state.batch&&innovation&&!batch?'<p class="warn">批量模块未加载，可单篇复核或刷新重试。</p>':''}
      ${state.innovation&&!innovation?'<p class="warn">分析模块未加载，请刷新后重试。原文复核仍可用。</p>':''}
      <div id="reviewEditor" hidden><label for="reviewTerms">技术词 · 每行一项，最多 6 项，近义词用 | 分隔</label>
      <textarea class="entry" id="reviewTerms" rows="4" maxlength="2000" spellcheck="false"></textarea>
      <div class="rv-tools">${button('reviewApply','Check','本机比对','primary')}${button('reviewRestore','RotateCcw','原始词')}
      <span class="warn" id="reviewTermError" role="alert"></span></div></div>
      <div id="reviewSummary"></div><div id="innovationPanel" hidden></div>
      <div class="rv-grid"><div class="rv-nav"><div class="rv-filters"><div class="field">${ico('Search')}
      <input id="reviewSearch" type="search" placeholder="题名或编号" aria-label="筛选题名或编号"></div>
      <select id="reviewFilter" aria-label="筛选资料"><option value="">全部</option><option value="P">论文</option>
      <option value="T">专利</option><option value="read">已读入</option></select></div>
      <div id="reviewSources" aria-label="候选来源"></div></div>
      <section id="reviewDetail" aria-label="当前材料"></section></div></div>`;
    get('#reviewTerms').value=s.terms;get('#reviewFilter').value=s.filter;get('#reviewSearch').value=s.query;
    get('#reviewSearch').oninput=e=>{s.query=e.target.value;list(true);};
    get('#reviewFilter').onchange=e=>{s.filter=e.target.value;list(true);};
    get('#reviewIdea').onchange=e=>{if(!busy)openReview(data,job,+e.target.value,analysis);};
    get('#reviewTerms').oninput=e=>{s.pending=e.target.value;};
    if(s.pending!==undefined)get('#reviewTerms').value=s.pending;
    if(!s.groups.length)get('#reviewEditor').hidden=false;
    refresh();
  }
  function refresh(){
    const missing=totals.missing.map(g=>g[0]),complete=totals.full.map(r=>r.row.ref);
    const gap=totals.state==='distributed'?'分散命中，不能合并为同一披露':
      complete.length?`全部词有线索：${complete.join('、')}，组合条件待核`:
      missing.length?`待补查：${missing.join('、')}`:labels[totals.state];
    get('#reviewSummary').innerHTML=`<b>可比对 ${totals.read.length} / ${rows.length}</b><span>${esc(gap)}</span>
      ${failed.length?`<span class="warn">原查询未完成：${esc(failed.join('、'))}</span>`:''}`;
    list(false);detail();view();
  }
  function showSource(ref){
    s.ref=ref;s.query=s.filter='';get('#reviewFilter').value=get('#reviewSearch').value='';
    current=results.find(r=>r.row.ref===ref);analysis=false;
    get('#reviewSources').scrollTop=0;view();list(false);detail();
    get('#reviewSources [aria-pressed=true]')?.focus({preventScroll:true});
  }
  function view(){
    if(!innovation)return;
    const panel=get('#innovationPanel');
    get('.rv-grid').hidden=get('#reviewSummary').hidden=get('#reviewExport').hidden=analysis;
    panel.hidden=!analysis;
    $('#dialogTitle').textContent=analysis?'创新与反证':'原文复核';
    get('#innovationOpen').innerHTML=analysis?ico('BookOpen')+'原文复核':ico('Lightbulb')+'创新与反证';
    $('#modal').scrollTop=0;
    if(analysis)innovation.mount(panel,analysisInput(),s,index,showSource,mark);
    else panel.replaceChildren();
  }
  function analysisInput(){return {topic:data.topic,idea,groups:s.groups,results,errors:s.errors,history:s.history};}
  function openBatch(){
    const box=get('#batchPanel'),workspace=get('#reviewWorkspace'),title=$('#dialogTitle');
    const previous=title.textContent;
    workspace.hidden=true;box.hidden=false;title.textContent='批量读取原文';$('#modal').scrollTop=0;
    batch.mount(box,job,analysisInput(),s,docs,(changed,compare)=>{
      box.hidden=true;box.replaceChildren();workspace.hidden=false;title.textContent=previous;
      if(compare){analysis=true;s.ivTab='cross';}
      if(changed||compare){calculate();refresh();}
      get(compare?'[data-iv-tab=cross]':'#batchOpen')?.focus({preventScroll:true});
    });
  }
  function list(reset){
    const visible=results.filter(({row:r,doc})=>(s.filter==='read'?doc:r.ref.startsWith(s.filter))&&
      (r.ref+' '+r.title+' '+r.url).toLowerCase().includes(s.query.trim().toLowerCase()));
    if(reset){back();current=visible[0];s.ref=current?.row.ref||'';detail();}
    const box=get('#reviewSources'),top=box.scrollTop;
    box.innerHTML=visible.map(r=>{
      const v=r.row,active=v.ref===s.ref;
      const status=r.doc?`${r.count}/${s.groups.length} · ${labels[r.state]}`:s.errors[v.ref]?'读取失败':v.relevance?.label||'仅题录';
      return `<button data-source-ref="${esc(v.ref)}" aria-pressed="${active}" title="${esc(v.title)}">
        <span><b>${esc(v.ref)}</b> ${esc(v.relation)}<small>${esc(status)}</small></span><strong>${esc(v.title)}</strong></button>`;
    }).join('')||'<p class="tiny">无匹配的来源</p>';
    box.scrollTop=reset?0:top;
    if(!reset&&!top){const active=box.querySelector('[aria-pressed=true]');if(active)box.scrollTop=active.offsetTop;}
  }
  function quote(h,adverse=false){
    if(!h)return '<span class="tiny">未定位</span>';
    const i=witnesses.push(h)-1;
    return `<div class="rv-quote"><button class="link" data-witness="${i}" title="展开原文上下文">${ico('FileText')}${esc(h.label)}</button>
      ${adverse?'<b class="warn">疑似否定</b>':''}<span>${mark(h.quote,h.within,h.term.length)}</span></div>`;
  }
  function hits(items){
    return items.map((h,i)=>`<div class="rv-pair"><b>${esc(s.groups[i].join(' / '))}</b><div>
      ${h.positive||!h.negative?quote(h.positive):''}${h.negative?quote(h.negative,true):''}</div></div>`).join('');
  }
  function proof(r){
    const {doc}=r;
    if(r.state==='unparsed')return `<p class="note">权项未自动分段，不计入命中。请逐条核对索引文本。</p>`;
    const chain=r.path?` · 第 ${r.path.join(' → ')} 项`:'';
    return `<div class="rv-heading"><h3>技术词比对</h3><b>${r.count}/${s.groups.length}　${labels[r.state]}${chain}</b></div>
      ${hits(r.hits)}${r.units?`<h3>权项与引用关系</h3>${r.units.map(u=>`<details><summary>${esc(u.label)} · ${u.count}/${s.groups.length}</summary>
        <p class="rv-text">${esc(u.text)}</p>${hits(u.hits)}</details>`).join('')}`:''}
      ${r.anchors.length?`<div class="rv-heading"><h3>论文定位</h3><span class="tiny">按原文词句推测，公式需核对版面</span></div>
      ${r.anchors.map(a=>`<div class="rv-pair"><b>${a.name}</b>${quote(a.hit,a.adverse)}</div>`).join('')}`:''}
      <p class="tiny rv-boundary">${doc.kind==='claims'?'权项编号及引用关系以原始公报为准。':''}词语重合不等于技术相同；未命中不能证明首创或可授权。</p>`;
  }
  function detail(){
    witnesses=[];
    const box=get('#reviewDetail');box.scrollTop=0;
    if(!current){box.innerHTML='<p class="tiny">当前范围没有可复核的资料。</p>';return;}
    const {row:r,doc}=current,t=r.ref.startsWith('T'),arxiv=r.url.startsWith('https://arxiv.org/abs/');
    const provider=t?'Semantic Scholar':arxiv?'arXiv':'Europe PMC';
    const code=doc?.code||r.url.match(/\/(?:patent|PAT)\/([A-Z0-9]+)/)?.[1];
    box.innerHTML=`<div class="rv-meta">${esc([r.ref,r.relation,r.ids.join(' / '),r.year,code].filter(Boolean).join('　·　'))}</div>
      <h2>${esc(r.title)}</h2><div class="rv-tools">${external(r.url,'题录来源')}
      ${t&&code?external('https://patents.google.com/patent/'+code,'复查公报'):''}
      ${doc&&!doc.local&&doc.url!==r.url?external(doc.url,'打开原文'):''}
      ${doc?button('reviewForget','X','移除材料'):''}</div>
      <div id="reviewStatus" role="status">${s.errors[r.ref]?`<p class="note" id="reviewError">${esc(s.errors[r.ref])}</p>`:''}</div>
      ${doc?`<div class="rv-provenance"><b>${esc(current.coverage)}</b><div>${esc(doc.identity)} · ${stamp(doc.at)}</div></div>
        ${proof(current)}${doc.claims?`<details><summary>索引权项原文</summary><p class="rv-text">${esc(doc.claims)}</p></details>`:''}`:
        `<div class="rv-empty"><h3>${t?'尚未读取权项':'尚未读取正文'}</h3><p>仅题录或摘要，不计入原文命中。</p>
        <div class="rv-tools">${!t||r.sources.includes('s2pat')?button('reviewFetch','Globe2',s.errors[r.ref]?'单独重试':t?'读取索引权项':arxiv?'读取公开 PDF':'读取开放段落','primary'):''}
        ${!t?`${button('reviewUpload','FileText','导入本机 PDF','outline')}<input type="file" accept="application/pdf,.pdf" id="reviewPDF" hidden>`:''}</div>
        <p class="tiny">${t&&!r.sources.includes('s2pat')?'无可用权项索引，需查原始公报。':`联网仅向 ${provider} 发送公开编号。`}${!t?' 本机 PDF 限 12 MB，不外传。':''}</p></div>
        <h3>待核技术词</h3><p class="rv-terms">${esc(s.groups.map(g=>g.join(' / ')).join('　·　')||'未指定')}</p>
        ${r.snippet?`<details><summary>题录摘要 · 不计入比对</summary><p class="rv-text">${esc(r.snippet)}</p></details>`:''}`}`;
    const pdf=get('#reviewPDF');if(pdf)pdf.onchange=()=>{if(pdf.files[0])read('original-pdf',pdf.files[0]);};
  }
  async function read(op,file){
    if(busy||!current)return;
    const ref=current.row.ref;
    busy=true;root.inert=true;
    get('#reviewStatus').textContent=file?'正在本机核对 PDF…':op==='forget'?'正在移除…':'正在读取指定来源…';
    try{
      let doc;
      if(file){
        if(file.size>12*1024*1024)throw Error('请选择 12 MB 以内的 PDF。');
        const res=await fetch('/api/reading/original-pdf',{method:'POST',headers:{'Content-Type':'application/pdf','X-Job':job,'X-Ref':ref},body:file});
        doc=await res.json();if(!res.ok)throw Error(doc.error);
      }else doc=await api('/api/reading/'+op,op==='forget'?{job,ref}:{job,ref,confirmed:true});
      if(op==='forget'){docs.delete(ref);if(s.filter==='read'){s.filter='';get('#reviewFilter').value='';}}
      else docs.set(ref,doc);
      delete s.errors[ref];
    }catch(e){s.errors[ref]=e.message;}
    finally{busy=false;root.inert=false;}
    if(root.isConnected){calculate();refresh();}
  }
  function context(h){
    const body=get('#reviewDetail'),r=current;
    const link=h.page&&!r.doc.local?external(r.doc.url+'#page='+h.page,'在 PDF 中打开'):'';
    const ctx=document.createElement('div');ctx.id='reviewContext';
    ctx.innerHTML=`<div class="rv-tools">${button('reviewBack','ChevronLeft','返回比对')}${link}</div>
      <h3>${esc(r.row.ref)} · ${esc(r.doc.code||'')}${esc(h.label)} · 原文上下文</h3>
      <p class="rv-text">${mark(h.text,h.start,h.term.length)}</p>`;
    body.hidden=true;body.after(ctx);get('#reviewBack').focus({preventScroll:true});
    get('#reviewContext mark').scrollIntoView({block:'center'});
  }
  function back(){get('#reviewContext')?.remove();get('#reviewDetail').hidden=false;}
  root.onclick=e=>{
    const b=e.target.closest('button');if(!b||busy)return;
    if(b.closest('#innovationPanel,#batchPanel'))return;
    if(b.id==='batchOpen'){back();openBatch();return;}
    if(b.id==='innovationOpen'){back();analysis=!analysis;view();return;}
    if(b.dataset.witness!==undefined){context(witnesses[+b.dataset.witness]);return;}
    if(b.id==='reviewExport'){
      const blob=new Blob([markdown(idea,s.groups,results,s.errors)],{type:'text/markdown;charset=utf-8'});
      const a=document.createElement('a');a.href=URL.createObjectURL(blob);a.download=`BeyondMuon-原文复核-${index+1}.md`;
      a.click();setTimeout(()=>URL.revokeObjectURL(a.href),30000);return;
    }
    back();
    if(b.dataset.sourceRef){s.ref=b.dataset.sourceRef;current=results.find(r=>r.row.ref===s.ref);list(false);detail();return;}
    if(b.id==='reviewEdit'){const editor=get('#reviewEditor');editor.hidden=!editor.hidden;if(!editor.hidden)get('#reviewTerms').focus();}
    if(b.id==='reviewRestore'){get('#reviewTerms').value=s.pending=draft(idea);}
    if(b.id==='reviewApply'){
      try{s.groups=Lens.parse(get('#reviewTerms').value);}
      catch(e){get('#reviewTermError').textContent=e.message;return;}
      s.terms=get('#reviewTerms').value;delete s.pending;get('#reviewTermError').textContent='';
      get('#reviewEditor').hidden=true;calculate();refresh();
    }
    if(b.id==='reviewUpload')get('#reviewPDF').click();
    if(b.id==='reviewFetch')read('original');
    if(b.id==='reviewForget')get('#reviewStatus').innerHTML=`<div class="rv-tools">从本任务的所有思路移除这份材料？${button('confirmForget','Check','确认移除')}${button('cancelForget','X','取消')}</div>`;
    if(b.id==='confirmForget')read('forget');
    if(b.id==='cancelForget')get('#reviewStatus').textContent='';
  };
  begin();
}

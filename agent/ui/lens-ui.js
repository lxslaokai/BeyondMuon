'use strict';
// Independent keys prevent two open tabs from replacing each other's evidence.
const Cases=(()=>{
  const prefix='beyondmuon.case.v1.',types={pending:'待核对',support:'支持证据',conflict:'冲突证据',trial:'实验预案'};
  const md=Evidence.md;
  function entries(){
    const rows=[];
    for(const key of Object.keys(localStorage).filter(k=>k.startsWith(prefix))){
      const r=JSON.parse(localStorage.getItem(key));
      if(!r||![r.name,r.at,r.source,r.body,r.note,r.type].every(s=>typeof s==='string')||
          !Object.hasOwn(types,r.type)||!Number.isFinite(Date.parse(r.at)))throw Error('bad record');
      rows.push({...r,key});
    }
    return rows.sort((a,b)=>b.at.localeCompare(a.at));
  }
  function open(name){
    let all;
    try{all=entries();}catch{dialog('创新档案','本机档案无法读取，未覆盖原记录。');return;}
    const rows=all.filter(r=>r.name===name);
    if(!rows.length){
      const names=[...new Set(all.map(r=>r.name))];
      dialog('创新档案',`<p class="ev-caption">本机 · ${names.length} 个创新点 · ${all.length} 条记录</p>`+
        (names.map((n,i)=>`<button class="desk-record" data-case-open="${i}">${ico('NotebookPen')}<span>${esc(n)}</span><small>${all.filter(r=>r.name===n).length} 条</small>${ico('ChevronRight')}</button>`).join('')||'<p id="caseEmpty">暂无已确认的证据</p>'));
      $('#body').querySelectorAll('[data-case-open]').forEach(b=>b.onclick=()=>open(names[+b.dataset.caseOpen]));
      return;
    }
    dialog('创新档案',`<h3>${esc(name)}</h3><div class="links"><button class="link" id="caseAll">${ico('ChevronLeft')}全部档案</button>
      <button class="outline" id="caseExport">${ico('Download')}${Cases.copy?'复制':'导出'}时间线</button><button class="link warn" id="caseDelete">删除本组</button></div>`+
      rows.map((r,i)=>`<article class="case-event"><small>${esc(stamp(r.at))} · ${types[r.type]}</small><h3>${esc(r.source)}</h3>
        <p>${esc(r.note)}</p><details ${i?'':'open'}><summary>存档依据</summary><p>${esc(r.body)}</p></details></article>`).join(''));
    $('#caseAll').onclick=()=>open();
    $('#caseExport').onclick=()=>{
      const text=['# '+md(name),'仅为人工记录和候选证据，不能证明首创或可授权。',...rows.slice().reverse().flatMap(r=>[
        `## ${r.at} · ${types[r.type]}`,md(r.source),md(r.note),...r.body.split('\n').map(line=>'> '+md(line))])].join('\n\n');
      if(Cases.copy){Cases.copy('创新档案 · Markdown',text);return;}
      const a=document.createElement('a');a.download='创新档案-'+rows[0].at.slice(0,10)+'.md';
      a.href=URL.createObjectURL(new Blob(['\ufeff',text],{type:'text/markdown;charset=utf-8'}));a.click();setTimeout(()=>URL.revokeObjectURL(a.href),30000);
    };
    $('#caseDelete').onclick=()=>{
      dialog('删除本组档案？',`<p>${esc(name)} · ${rows.length} 条记录，删除后无法恢复。</p><button class="outline" id="caseConfirmRemove">确认删除</button>`);
      $('#caseConfirmRemove').onclick=()=>{
        try{rows.forEach(r=>localStorage.removeItem(r.key));open();}catch{dialog('删除未完成','请核对本机存储状态。');}
      };
    };
  }
  function add(name,source,body,note=''){
    let names;
    try{names=[...new Set(entries().map(r=>r.name))];}catch{dialog('存档不可用','本机存储不可读，原档案未更改。');return;}
    dialog('追加创新证据',`<div class="lens-editor"><p class="ev-caption">仅保存在此设备、当前浏览器或应用中 · 不发送给模型</p>
      <label>创新点名称<input id="caseName" list="caseNames" maxlength="100" value="${esc(name.slice(0,100))}"></label>
      <datalist id="caseNames">${names.map(n=>`<option value="${esc(n)}"></option>`).join('')}</datalist>
      <label>证据类型<select id="caseType">${Object.entries(types).map(([k,v])=>`<option value="${k}">${v}</option>`).join('')}</select></label>
      <b>${esc(source)}</b><details class="case-event"><summary>核对将保存的内容 · ${body.length} 字符</summary><p>${esc(body)}</p></details>
      <label>补充说明<textarea id="caseNote" maxlength="600" rows="2">${esc(note)}</textarea></label>
      <p role="alert" class="warn" id="caseError"></p><button class="primary" id="caseSave">${ico('Check')}确认存档</button></div>`);
    $('#caseSave').onclick=()=>{
      const row={at:new Date().toISOString(),name:$('#caseName').value.trim(),type:$('#caseType').value,note:$('#caseNote').value.trim(),source,body};
      if(!row.name||/sk-[\w-]{12,}/i.test(JSON.stringify(row))){$('#caseError').textContent='请填写创新点名称，勿包含密钥。';return;}
      try{
        const id=Array.from(crypto.getRandomValues(new Uint32Array(4))).join('-');
        localStorage.setItem(prefix+id,JSON.stringify(row));
      }catch{$('#caseError').textContent='写入失败，请检查空间或存储权限；原记录未覆盖。';return;}
      open(row.name);
    };
  }
  function review(papers,s){
    const result=Lens.compare(papers,s.groups,s.claims),plan=Lens.trial(papers,s.groups,result);
    const refs=new Map();
    for(const h of [...result.rows.flatMap(r=>r.hits),...plan.sources,plan.warning].filter(Boolean)){
      const p=papers[parseInt(h.ref,10)-1],c=s.claims[+h.ref.slice(1)-1];
      const origin=h.ref.startsWith('P')?`${c.id} · 权利要求 ${c.number} · 手录未验真`:
        [p.title,p.doi||p.url||p.venue,p.year].filter(Boolean).join(' · ');
      refs.set(h.ref+' '+h.quote,`[${h.ref}] ${origin} · ${h.label}：${h.quote}`);
    }
    const body=[s.draft,Lens.states[result.state]+'（文字初筛）',...refs.values(),
      '人工判断：'+Lens.verdicts[s.verdict]+(s.source?` [${s.source}] ${s.reason}`:''),
      '未执行：'+plan.title,...Object.entries(Lens.trialFields).filter(([k])=>plan[k]).map(([k,v])=>v+'：'+plan[k])].join('\n');
    add(s.groups.map(g=>g[0]).join(' + '),'反查 · '+Lens.verdicts[s.verdict],body);
  }
  return {open,add,review,copy:null};
})();

// This view owns no transport. All six fields and feature checks resolve against the active reading.
function mountLens(root,papers){
  if(!root)return;
  const s=Lens.session(papers),matrix=Lens.matrix(papers),get=q=>root.querySelector(q);
  const title=(id,name)=>`<h3><small>${esc(id)}</small>${esc(name)}</h3>`;
  const quote=h=>`<p class="lens-quote">${esc(h.quote)}</p><div class="lens-ref">
    ${h.ref.startsWith('P')?`<button class="link" data-claim-ref="${h.ref}">${ico('FileText')}[${h.ref}] ${esc(h.label)}</button>`:
    `<button class="link" ${h.page?`data-local-page="${h.ref}"`:`data-cite="${h.ref}" data-quote="${esc(h.quote)}"`}>${ico('BookOpen')}[${h.ref}] ${esc(h.label)}</button>`}
    ${h.caution?`<span class="lens-warn">${ico('CircleAlert')} 核对否定或反例</span>`:''}</div>`;
  const hint=text=>`<p class="ev-caption">${esc(text)}</p>`;
  function reading(){
    const counts=Lens.labels.map((_,j)=>matrix.filter(row=>row[j]).length);
    if(!counts[s.field]&&!s.touched)s.field=Math.max(0,counts.findIndex(n=>n));
    return `<div class="lens-fields" role="group" aria-label="对读维度">${Lens.labels.map((label,j)=>
      `<button data-field="${j}" aria-pressed="${j===s.field}">${label}<small>${counts[j]}</small></button>`).join('')}</div>
      ${hint(`已定位 ${counts[s.field]} / ${papers.length} 份 · 文字线索，未定位不代表原文没有`)}
      ${papers.map((p,i)=>`<article class="lens-row">${title(String(i+1).padStart(2,'0'),p.title)}
        ${matrix[i][s.field]?quote(matrix[i][s.field]):hint(p.parts?.length?'当前文本未定位到'+Lens.labels[s.field]+'线索':'仅题录 · 无原文')}</article>`).join('')}`;
  }
  function claims(){
    const links=Lens.dependencies(s.claims);
    return s.claims.map((c,i)=>`<details id="claimP${i+1}" class="lens-claim"><summary>[P${i+1}] ${esc(c.id)} · 权利要求 ${c.number}
      <small class="${['linked','root'].includes(links[i].status)?'':'lens-warn'}">${esc(links[i].label)}</small></summary>
      ${hint('手录权项 · 未验真')}<p>${esc(c.text)}</p><button class="link" data-remove-claim="${i}">${ico('X')}移除此项</button></details>`).join('');
  }
  function trial(result){
    const plan=Lens.trial(papers,s.groups,result);
    if(plan.kind==='gap')return hint(plan.title);
    return `<details id="lensTrial" ${s.openTrial?'open':''}>
      <summary>${ico('FlaskConical')}<b>${esc(plan.title)}</b>${ico('ChevronDown')}</summary>
      ${hint('本机建议 · 尚未执行')}
      <dl>${Object.entries(Lens.trialFields).filter(([k])=>plan[k]).map(([k,label])=>
        `<dt>${label}</dt><dd>${esc(plan[k])}</dd>`).join('')}</dl>
      ${plan.warning?`<h3 class="lens-warn">${ico('CircleAlert')}反例或局限</h3>${quote(plan.warning)}`:''}
      ${plan.match?`<button class="link" data-review-match="${plan.match}">${ico('BookOpen')}核对 [${plan.match}] 的命中原文</button>`:
        '<h3>原文依据</h3>'+plan.sources.map(quote).join('')}</details>`;
  }
  function results(){
    if(!s.groups.length)return '';
    const result=Lens.compare(papers,s.groups,s.claims);
    const refs=new Set(result.rows.flatMap(r=>r.hits.filter(Boolean).map(h=>h.ref)));
    const opts=Object.entries(Lens.verdicts).map(([v,label])=>`<option value="${v}" ${s.verdict===v?'selected':''}>${label}</option>`).join('');
    const ordered=result.rows.slice().sort((a,b)=>b.count-a.count);
    return `<div id="lensFinding" role="status"><b>${Lens.states[result.state]}</b><p>${esc(result.next)}</p></div>
      ${hint('按字词初筛 · 同词不代表等同，未命中不证明首创')}
      <button id="lensArchive" class="link">${ico('NotebookPen')}存入创新档案</button>${trial(result)}
      ${ordered.map((r,i)=>`<details id="match${r.id}" class="lens-result" ${!i&&r.available?'open':''}><summary>
        ${ico('ChevronDown')}<span>[${r.id}] ${esc(r.name)}</span><b>${r.available?r.count+' / '+s.groups.length:'仅题录'}</b></summary>
        ${r.available?r.hits.map((h,j)=>`<div class="lens-one"><b>${esc(s.groups[j].join(' / '))}</b>
          ${h?quote(h):hint('未命中')}</div>`).join(''):hint('无原文，未参与比对')}</details>`).join('')}
      ${refs.size?`<div class="lens-verdict"><h3>${ico('NotebookPen')}人工判断</h3><div><select id="lensVerdict" aria-label="判断">${opts}</select>
        <select id="lensSource" aria-label="判断依据"><option value="">选择依据</option>${[...refs].map(r=>`<option ${s.source===r?'selected':''} value="${r}">[${r}]</option>`).join('')}</select></div>
        <textarea id="lensReason" aria-label="判断理由" rows="2" maxlength="600" placeholder="相似点、不同条件或可推翻假设的实验">${esc(s.reason)}</textarea>
        <div><button id="lensSave" class="outline">${ico('Check')}记录判断</button><span role="status" id="lensSaved">${s.source?'已记录 · '+Lens.verdicts[s.verdict]:''}</span></div></div>`:''}`;
  }
  function check(){
    return `<label for="lensTerms">技术特征 <small>每行一项，最多 6 项 · 同义词用 | 分隔</small></label>
      <textarea maxlength="1000" id="lensTerms" rows="3" spellcheck="false" placeholder="邻居采样 | neighbor sampling&#10;注意力机制 | attention">${esc(s.draft)}</textarea>
      <div class="lens-actions"><button class="primary" id="lensRun">${ico('ScanSearch')}本机比对</button>
        <button class="link" id="lensPatent" ${s.claims.length>=Lens.claimLimit?'disabled':''}>${ico('FileText')}加入权项${s.claims.length?' · '+s.claims.length:''}</button>
        <button id="lensReset" title="清空本次比对和手录权项" aria-label="清空本次比对和手录权项">${ico('RotateCcw')}</button></div>
      ${hint('未存档的判断和权项仅本次会话有效 · 不发给模型')}
      <div id="lensMessage" role="status"></div>${claims()}<div id="lensResults">${results()}</div>`;
  }
  function render(){
    root.innerHTML=`<div class="lens-tabs"><div class="seg" role="group" aria-label="证据视图">
      <button data-lens-tab="read" class="${s.tab==='read'?'on':''}" aria-pressed="${s.tab==='read'}">${ico('Layers3')}六维对读</button>
      <button data-lens-tab="check" class="${s.tab==='check'?'on':''}" aria-pressed="${s.tab==='check'}">${ico('Lightbulb')}创新反查</button></div>
      <span>${ico('ShieldCheck')} 本机</span></div>${s.tab==='read'?reading():check()}`;
    const details=get('#lensTrial');
    if(details)details.ontoggle=()=>{if(details.isConnected)s.openTrial=details.open;};
    const terms=get('#lensTerms');
    if(terms)terms.oninput=()=>{
      s.draft=terms.value;s.groups=[];s.openTrial=false;Lens.clearVerdict(s);get('#lensResults').replaceChildren();
      get('#lensMessage').textContent='';
    };
  }
  function addClaim(){
    dialog('加入专利权利要求',`<div class="lens-editor"><label>公开号或授权公告号<input id="claimPublication" maxlength="32" placeholder="例如 CN1234567A"></label>
      <label>编号 <small>批量粘贴留空</small><input id="claimNo" inputmode="numeric" maxlength="4" placeholder="单条无编号时填写"></label>
      <label>权利要求原文<textarea id="claimText" rows="6" placeholder="1. 一种数据处理方法，包括……&#10;2. 根据权利要求1所述的方法，进一步……"></textarea></label>
      ${hint(`本机手录 · 未联网验真 · 余 ${Lens.claimLimit-s.claims.length} 条，每条 12 至 4000 字符。仅展开同一公开号的单一引用链。`)}
      <p id="claimMessage" role="alert"></p><button class="primary" id="claimSave">${ico('Check')}加入比对</button></div>`);
    $('#claimSave').onclick=()=>{
      try{
        const text=$('#claimText').value;
        if(text.length>100000)throw Error('本批超过 10 万字符，未加入。');
        s.claims=Lens.importClaims(s.claims,$('#claimPublication').value,$('#claimNo').value.trim(),text);
        Lens.clearVerdict(s);$('#modal').close();render();
      }catch(error){$('#claimMessage').textContent=error.message;}
    };
  }
  root.onclick=e=>{
    const b=e.target.closest('button');if(!b)return;
    const d=b.dataset;
    if(d.cite)return; // Parent view resolves model citation IDs.
    if(d.claimRef||d.reviewMatch){
      const item=get(d.claimRef?'#claim'+d.claimRef:'#match'+d.reviewMatch);item.open=true;
      item.querySelector('summary').focus({preventScroll:true});item.scrollIntoView({block:'center'});return;
    }
    if(d.localPage){
      const [id,n]=d.localPage.split(':p'),p=papers[+id-1];
      const item=p.textPages.find(x=>x.page===+n);
      const sentence=b.closest('.lens-ref').previousElementSibling.textContent;
      const offset=item.text.indexOf(sentence);
      dialog(`资料 ${id} · 第 ${n} 页`, `<div class="lens-page">${offset<0?esc(item.text):esc(item.text.slice(0,offset))+`<mark>${esc(sentence)}</mark>`+esc(item.text.slice(offset+sentence.length))}</div>`);
      $('#body mark')?.scrollIntoView({block:'center'});return;
    }
    if(d.lensTab){s.tab=d.lensTab;render();return;}
    if(d.field!==undefined){s.touched=true;s.field=+d.field;render();get(`[data-field="${s.field}"]`).focus({preventScroll:true});return;}
    if(b.id==='lensPatent'){addClaim();return;}
    if(b.id==='lensArchive'){
      if(get('#lensVerdict')&&(get('#lensVerdict').value!==s.verdict||get('#lensSource').value!==s.source||get('#lensReason').value.trim()!==s.reason)){
        get('#lensMessage').textContent='请先记录已修改的人工判断。';get('#lensSave').focus();return;
      }
      Cases.review(papers,s);return;
    }
    if(d.removeClaim!==undefined){s.claims.splice(+d.removeClaim,1);Lens.clearVerdict(s);render();return;}
    if(b.id==='lensReset'){
      if(s.claims.length||s.source){
        dialog('清空本次比对？','<p>将移除手录权项和人工判断，保留论文与阅读报告。</p><button class="outline" id="lensClear">确认清空</button>');
        $('#lensClear').onclick=()=>{$('#modal').close();reset();};
      }else reset();
      return;
    }
    if(b.id==='lensRun'){
      try{s.groups=Lens.parse(s.draft);render();}
      catch(error){get('#lensMessage').textContent=error.message;}
    }
    if(b.id==='lensSave'){
      const verdict=get('#lensVerdict').value,source=get('#lensSource').value,reason=get('#lensReason').value.trim();
      if(verdict==='pending')Lens.clearVerdict(s);
      else if(!source||!reason){get('#lensSaved').textContent='请选择依据并填写理由';return;}
      else Object.assign(s,{verdict,source,reason});
      get('#lensSaved').textContent='已记录 · '+Lens.verdicts[verdict];
    }
  };
  function reset(){Object.assign(Lens.clearVerdict(s),{groups:[],draft:'',claims:[],openTrial:false});render();}
  render();
}

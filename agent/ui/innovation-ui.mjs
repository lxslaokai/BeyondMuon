import {analyze,boundary,cross,minimum,ordering,proposed,report} from './innovation.mjs';
import {review} from './review.mjs';

const tabs=[['compare','ScanSearch','差异与反证'],['draft','NotebookPen','修改与论证'],['trial','FlaskConical','判别实验']];
if(state.batch)tabs.splice(1,0,['cross','Layers3','交叉比对']);
const mechanism=state.mechanism?await import('./mechanism-ui.mjs').catch(()=>null):null;
if(mechanism)tabs.splice(2,0,['mechanism','Network','机制对照']);
const option=(id,title,selected)=>`<option value="${esc(id)}" ${id===selected?'selected':''}>${esc(title)}</option>`;
const list=items=>`<ol>${items.map(x=>`<li>${esc(x)}</li>`).join('')}</ol>`;
const action=(id,icon,text,kind='link')=>`<button type="button" class="${kind}" id="${id}">${ico(icon)}${text}</button>`;

function pending(m){
  const priority={priority:0,possible:1,unknown:2,weak:3};
  const weight=({r,error})=>(priority[r.row.relevance?.level]??2)*4+Number(r.row.relation!=='直接反查')+Number(!!error)*20;
  return m.sources.filter(x=>!x.base&&!x.r.doc&&(!x.r.row.ref.startsWith('T')||x.r.row.sources.includes('s2pat')))
    .sort((a,b)=>weight(a)-weight(b))[0];
}

function side(m){
  const next=pending(m),failed=m.sources.filter(x=>x.error||['empty','unparsed'].includes(x.r.state));
  const card=(u,i)=>`<button data-unit="${esc(u.id)}" aria-pressed="${u.id===m.focus?.id}">
    <span><b>${i+1}.　${esc(u.ref)}</b>${esc(u.label)}<strong>${u.count}/${m.groups.length}</strong></span>
    ${esc(u.r.row.title)}<small>${esc(u.isBase?'研究起点':u.r.row.relation)} · ${esc(u.r.row.ids.join(' / '))}${u.mixed?' · 语境待核':''}${u.r.state==='split'?' · 跨项分散':''}</small></button>`;
  return `<div class="iv-side"><h3>外部反证候选 <span>${m.ranked.length}</span></h3>
    <div id="ivRanking">${m.ranked.map(card).join('')||'<p class="tiny">暂无带肯定线索的外部材料。</p>'}</div>
    ${m.ranked.length?`<details><summary>排序依据</summary>${ordering}</details>`:''}
    ${m.cautions.length?`<details><summary>比较、举例或否定 · ${m.cautions.length} 个单元</summary>${m.cautions.map(card).join('')}</details>`:''}
    ${next?`<div class="iv-next"><h3>下一份待核原文</h3><p class="tiny">${esc(next.r.row.relevance?.label||'仅题录')} · ${esc(next.r.row.relation)}</p>
      <p>${esc(next.r.row.title)}</p><button id="ivNext" data-open-ref="${esc(next.r.row.ref)}" class="link">${ico('BookOpen')}查看 ${esc(next.r.row.ref)} 题录${ico('ChevronRight')}</button></div>`:''}
    ${failed.length?`<details><summary class="warn">读取或解析受限 · ${failed.length}</summary>${failed.map(({r,error})=>
      `<button class="link" data-open-ref="${esc(r.row.ref)}">${esc(r.row.ref)} · ${esc(error||r.coverage)}</button>`).join('')}</details>`:''}</div>`;
}

function matrix(m,quote){
  const f=m.focus;
  return `<div class="iv-main"><div class="iv-title"><h3>技术差异表</h3>
    ${f?`<select aria-label="切换对照材料或权项" id="ivCompare">${m.all.map(u=>option(u.id,`${u.ref} · ${u.label} · ${u.count}/${m.groups.length}${u.isBase?' · 研究起点':''}`,f.id)).join('')}</select>`:''}</div>
    ${f?`<div class="iv-source"><button class="link" data-open-ref="${esc(f.ref)}">${ico('FileText')}${esc(f.ref)} · ${esc(f.r.row.title)}${ico('ChevronRight')}</button>
      <p class="tiny">${esc([f.isBase?'研究起点':f.r.row.relation,f.r.row.ids.join(' / '),f.r.coverage].filter(Boolean).join(' · '))}</p></div>`:''}
    <table id="ivMatrix"><thead><tr><th>拟议动作 / 检索词</th><th>原文线索</th><th>待核差异</th></tr></thead><tbody>
    ${m.rows.map(x=>`<tr><td>${esc(x.action)}${x.term!==x.action?`<small>${esc(x.term)}</small>`:''}</td>
      <td>${quote(x.hit.positive)}${quote(x.hit.comparison,'比较或举例')}${quote(x.hit.negative,'疑似否定')}${!x.hit.positive&&!x.hit.comparison&&!x.hit.negative?`<span class="tiny">${f?'本单元未定位':'暂无原文'}</span>`:''}</td>
      <td>${esc(x.question)}</td></tr>`).join('')}</tbody></table>
    ${f?.r.state==='split'?'<p class="warn">其余线索分散在其他权项，未合并计入当前单元。</p>':''}
    ${m.gap?`<p class="iv-hypothesis"><b>待验证组合</b>　${m.gap.features.map((i,k)=>esc(m.rows[i].action)+' · '+esc(m.gap.refs[k])).join(' ＋ ')}</p>`:''}</div>`;
}

function comparison(m,proofs){
  const {rows,summary,additional}=cross(m);
  const cell=(u,hit,i)=>{
    const link=(h,label,kind)=>!h?'':`<button class="link ${kind}" data-proof="${proofs.push({h,u})-1}" title="${esc(h.quote)}">
      ${ico(kind==='positive'?'FileText':'CircleAlert')}<span>${label}<small>${esc(h.label)}</small></span></button>`;
    const content=link(hit.positive,'肯定线索','positive')+link(hit.comparison,'比较或举例','warn')+link(hit.negative,'疑似否定','warn');
    return `<td data-term="${esc(m.rows[i].term)}">${content||'<span class="tiny">未定位</span>'}</td>`;
  };
  const limited=m.sources.filter(({r,error})=>error||['empty','unparsed'].includes(r.state));
  return `<div id="ivCross"><div class="cx-summary"><h3>${esc(summary)}</h3>
    <p class="tiny">研究起点 ${m.seedRefs.length} 份 · 外部 ${m.external.length} 份 · 读取或解析受限 ${limited.length} 份 · 仅题录 ${m.results.length-m.read.length-limited.length} 份</p></div>
    ${rows.length&&m.groups.length?`<table><thead><tr><th scope="col">来源与最强单元</th>${m.rows.map(x=>`<th scope="col">${esc(x.term)}</th>`).join('')}</tr></thead><tbody>
      ${rows.map(u=>`<tr data-cross="${esc(u.id)}"><th scope="row"><button class="link" data-unit="${esc(u.id)}">${esc(u.ref+' · '+u.label)} ${ico('ChevronRight')}</button>
        <small>${esc(u.isBase?'研究起点':u.r.row.relation)} · ${u.count}/${m.groups.length}${u.r.state==='split'?' · 跨项分散':''}</small>
        <button class="cx-title" data-open-ref="${esc(u.ref)}">${esc(u.r.row.title)}</button></th>${u.hits.map((h,i)=>cell(u,h,i)).join('')}</tr>`).join('')}
    </tbody></table>`:''}
    ${additional.length?`<details id="ivOther"><summary>其他权项的独立出处 · ${additional.length}（不合并）</summary>${additional.map(u=>
      `<button class="link" data-unit="${esc(u.id)}">${ico('FileText')}${esc(u.ref+' · '+u.label+' · '+m.rows.filter((_,i)=>u.hits[i].positive).map(x=>x.term).join('、'))}</button>`).join('')}</details>`:''}
    ${limited.length?`<details><summary>受限来源 · ${limited.length}</summary>${limited.map(({r,error})=>
      `<button class="link" data-open-ref="${esc(r.row.ref)}">${esc(r.row.ref+' · '+(error||r.coverage))}</button>`).join('')}</details>`:''}
    ${m.history.length?`<details><summary>近期批次 · ${m.history.length}</summary>${m.history.slice().reverse().map(batch=>`<p>${esc(stamp(batch[0].at))}　${esc(batch.map(e=>e.ref+' '+e.outcome).join(' · '))}</p>`).join('')}</details>`:''}</div>`;
}

function draft(m){
  return `<div id="ivDraft" class="iv-columns"><section><h3>修改建议</h3>${list(m.suggestions)}
    ${m.idea.risk?`<h3>原思路风险提示 · 未核实</h3><p>${esc(m.idea.risk)}</p>`:''}
    ${m.gap?`<div class="rv-tools">${m.gap.sources.map(u=>`<button class="link" data-unit="${esc(u.id)}">${ico('FileText')}${esc(u.ref+' · '+u.label)}</button>`).join('')}</div>`:''}</section>
    <section><h3>创造性讨论草稿</h3>${m.reasoning.map(([k,v])=>`<div class="iv-argument"><b>${k}</b><p>${esc(v)}</p></div>`).join('')}
    ${m.lead?`<button class="link" data-unit="${esc(m.lead.id)}">${ico('BookOpen')}核对 ${esc(m.lead.ref)} 原句</button>`:''}</section></div>`;
}
function trial(m){
  const t=m.trial;
  return `<div id="ivTrial" class="iv-columns"><section><h3>对照设计 · 未执行</h3>
    ${t?`<p>${esc(t.controls)}</p><div class="iv-arms">${t.arms.map(x=>`<p>${esc(x)}</p>`).join('')}</div><p class="tiny">${esc(t.note)}</p>`:'<p>需先取得可比对原文并设定技术词。</p>'}
    ${m.idea.test?`<h3>原思路实验建议</h3><p>${esc(m.idea.test)}</p>`:''}</section>
    ${t?`<section><h3>否证条件</h3><p>${esc(t.reject)}</p><h3>逐项消融</h3>${list(t.ablations)}</section>`:''}</div>`;
}

function editor(m){
  const s=m.settings;
  const field=(id,label,value,placeholder='',size=160)=>`<label>${esc(label)}<input id="iv${id}" class="entry" maxlength="${size}" value="${esc(value)}" placeholder="${esc(placeholder)}" autocomplete="off"></label>`;
  return `<div class="iv-editor"><h3>研究假设 <small>仅本页 · 未写入原任务</small></h3>
    <label>另标研究起点（自动识别项仍保留）<select class="entry" id="ivBase">${option('','仅自动识别',s.base)}
    ${m.read.map(r=>option(r.row.ref,r.row.ref+' · '+r.row.title,s.base)).join('')}</select></label>
    <div class="iv-fields">${m.groups.map(([word],i)=>field('Action'+i,'拟议动作 · '+word,proposed(s,word),word)).join('')}
    ${field('Condition','输入或触发条件',s.condition,'例如：固定训练预算与数据划分')}${field('Effect','目标效果',s.effect,'例如：降低验证损失')}</div>
    <div class="iv-fields iv-metrics">${field('Metric','主指标（含单位）',s.metric,'例如：单步耗时 ms',64)}
      <label>改善方向<select class="entry" id="ivDirection">${option('higher','越高越好',s.direction)}${option('lower','越低越好',s.direction)}</select></label>
      ${field('Threshold','最低改善幅度（绝对值）',s.threshold,'例如：0.5',24)}</div>
    <div class="rv-tools">${action('ivApply','Check','应用假设','primary')}${action('ivCancel','X','取消')}<span id="ivError" role="alert" class="warn"></span></div></div>`;
}

export function mount(root,input,s,index,showSource,mark){
  const get=sel=>root.querySelector(sel);
  const settings=s.hypothesis??={};
  let m,proofs,alignment;
  const aligned=()=>alignment??=mechanism.prepare(m,s);
  function quote(h,caution=''){
    if(!h)return '';
    const n=proofs.push({h,u:m.focus})-1;
    return `<div class="rv-quote"><button class="link" data-proof="${n}" title="展开原文上下文">${ico('FileText')}${esc(h.label)}</button>
      ${caution?`<b class="warn">${caution}</b>`:''}<span>${mark(h.quote,h.within,h.term.length)}</span></div>`;
  }
  function draw(tab=s.ivTab||'compare'){
    if(tab==='mechanism'&&!mechanism)tab='compare';
    s.ivTab=tab;proofs=[];m=analyze({...input,settings});
    root.innerHTML=`<div class="iv-content"><div class="iv-status" role="status"><div><h2>${esc(m.headline)}</h2><p>${esc(m.next)}</p></div>
      <div class="iv-count"><strong>${m.read.length} / ${m.results.length}</strong> 可比对　外部 ${m.external.length} 份</div></div>
      ${m.failed.length?`<p class="warn">原查询未完成：${esc(m.failed.join('、'))}</p>`:''}
      <div class="iv-bar"><div class="iv-tabs" role="group" aria-label="分析视图">${tabs.map(([key,icon,title])=>
        `<button data-iv-tab="${key}" aria-pressed="${key===tab}">${ico(icon)}${title}</button>`).join('')}</div>
        <div>${action('ivSettings','SlidersHorizontal','研究假设')}${action('ivExport','Download','导出分析单')}</div></div>
      ${state.mechanism&&!mechanism?'<p class="warn">机制对照未加载，本次导出不含此项。</p>':''}
      ${tab==='compare'?`<div class="iv-layout">${matrix(m,quote)}${side(m)}</div>`:tab==='cross'?comparison(m,proofs):tab==='mechanism'?mechanism.panel(aligned(),proofs,mark,pending(m)):tab==='draft'?draft(m):trial(m)}
      <p class="tiny iv-foot">${boundary} 导出含原句和本页假设。</p></div>`;
    const select=get('#ivCompare');
    if(select)select.onchange=()=>{settings.focus=select.value;draw();get('#ivCompare').focus({preventScroll:true});};
    const pair=get('#mcPair');
    if(pair)pair.onchange=()=>{aligned().session.index=+pair.value;draw();get('#mcPair').focus({preventScroll:true});};
  }
  function apply(){
    const val=id=>get('#iv'+id).value.trim();
    const threshold=val('Threshold'),metric=val('Metric');
    if(threshold&&minimum(metric,threshold)===null){
      get('#ivError').textContent='请填写主指标，并将最低改善幅度设为正数。';return;
    }
    if((settings.base||'')!==val('Base')){delete settings.focus;delete s.mechanism;alignment=null;}
    Object.assign(settings,{actions:Object.fromEntries(m.groups.map(([word],i)=>[word,val('Action'+i)])),base:val('Base'),
      metric,threshold,direction:val('Direction'),condition:val('Condition'),effect:val('Effect')});
    draw();get('#ivSettings').focus();
  }
  let restore;
  function context(button){
    const {h,u}=proofs[+button.dataset.proof];
    const ctx=document.createElement('div');ctx.id='ivContext';
    ctx.innerHTML=`<div class="rv-tools">${action('ivBack','ChevronLeft',s.ivTab==='mechanism'?'返回机制对照':s.ivTab==='cross'?'返回交叉比对':'返回差异表')}<b>${esc(u.ref+' · '+h.label)}</b></div>
      <h3>${esc(u.r.row.title)}</h3><p class="rv-text">${mark(h.text,h.start,h.term.length)}</p>`;
    const pos=$('#modal').scrollTop;
    restore=()=>{ctx.remove();get('.iv-content').hidden=false;button.focus({preventScroll:true});$('#modal').scrollTop=pos;};
    get('.iv-content').hidden=true;root.append(ctx);get('#ivBack').focus({preventScroll:true});ctx.querySelector('mark').scrollIntoView({block:'center'});
  }
  root.onclick=e=>{
    const b=e.target.closest('button');if(!b)return;
    if(b.dataset.openRef)return showSource(b.dataset.openRef);
    if(b.dataset.ivTab){draw(b.dataset.ivTab);get('[data-iv-tab][aria-pressed=true]').focus({preventScroll:true});return;}
    if(b.dataset.unit){settings.focus=b.dataset.unit;draw('compare');get('#ivCompare').focus();return;}
    if(b.dataset.proof!==undefined)return context(b);
    if(b.dataset.vote){
      const {view,session}=aligned(),id=view.pairs[session.index].id;
      if(b.dataset.vote==='pending')session.votes.delete(id);else session.votes.set(id,b.dataset.vote);
      draw();get('[data-vote][aria-pressed=true]').focus({preventScroll:true});return;
    }
    if(b.id==='ivBack')return restore();
    if(b.id==='ivSettings'){root.innerHTML=editor(m);get('#ivBase').focus();return;}
    if(b.id==='ivCancel'){draw();get('#ivSettings').focus();return;}
    if(b.id==='ivApply')return apply();
    if(b.id==='ivExport'){
      const extra=mechanism?'\n'+aligned().export():'';
      const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([report(m),extra],{type:'text/markdown;charset=utf-8'}));
      a.download=`BeyondMuon-创新与反证-${input.example?'合成示例':index+1}.md`;a.click();setTimeout(()=>URL.revokeObjectURL(a.href),30000);
    }
  };
  draw();
}

// The example goes through the same original-text scanner, never through the job or upload APIs.
export function example(){
  dialog('创新与反证 · 合成示例',`<div id="reviewPanel"><div class="rv-top"><select id="ivExampleCase" aria-label="权项引用条件">
    <option value="chain">情形一 · 第 2 项明确引用第 1 项</option><option value="split">情形二 · 两项相互独立</option>
    ${mechanism?'<option value="bilingual">情形三 · 中英文异词与触发条件</option>':''}</select>
    <span class="warn">虚构材料，不能作为查新证据</span></div><div id="innovationPanel"></div>
    <details id="ivExampleText"><summary>合成材料原文</summary><p class="rv-text"></p></details></div>`);
  const select=$('#ivExampleCase'),body=$('#ivExampleText');
  if(mechanism&&new URLSearchParams(location.search).get('mechanism')==='1')select.value='bilingual';
  const mark=(text,at,n)=>esc(text.slice(0,at))+'<mark>'+esc(text.slice(at,at+n))+'</mark>'+esc(text.slice(at+n));
  const show=()=>{body.open=true;body.querySelector('summary').focus();body.scrollIntoView({block:'nearest'});};
  function run(){
    if(select.value==='bilingual'){
      const {input,text}=mechanism.example();body.open=false;body.querySelector('p').textContent=text;
      mount($('#innovationPanel'),input,{ivTab:'mechanism'},0,show,mark);$('#modal').scrollTop=0;return;
    }
    const linked=select.value==='chain',groups=[['大小筛选'],['分块压缩']];
    const paragraph='读取每个文件的长度，通过大小筛选确定待处理文件。';
    const claims='1. 一种文件处理方法，通过大小筛选确定待处理文件。\n2. '+
      (linked?'根据权利要求 1 所述的方法，':'一种文件处理方法，')+'将文件按页划分后执行分块压缩。';
    const row=(ref,title)=>({ref,title,ids:['R1'],relation:'直接反查',url:'',sources:[]});
    const results=[review(row('P01','合成论文 · 文件选择'),{ref:'P01',kind:'excerpt',paper:{parts:[{label:'正文第 1 段',text:paragraph}]}},groups),
      review(row('T01','合成专利 · 文件处理'),{ref:'T01',kind:'claims',code:'ZZ0000A1',claims},groups)];
    const idea={title:'合成示例 · '+(linked?'单一引用链':'两条独立权项'),hits:['R1'],screen:{failed:[]},
      risk:'两个动作可能只是常规搭配。先核对作用对象与执行次序，再检验计算开销。'};
    const s={hypothesis:{condition:'固定文件集与压缩等级',effect:'降低单次归档耗时',metric:'单次耗时 ms',direction:'lower',threshold:'0.5',
      actions:{'大小筛选':'按大小选取文件','分块压缩':'按页分块后压缩'}}};
    body.open=false;body.querySelector('p').textContent='P01 · '+paragraph+'\n\nT01 · ZZ0000A1（虚构）\n'+claims;
    mount($('#innovationPanel'),{topic:'虚构材料，不能作为查新证据',idea,groups,results,example:true},s,0,show,mark);
    $('#modal').scrollTop=0;
  }
  select.onchange=run;run();
}

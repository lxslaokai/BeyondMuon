import {align,decisions,dimensions,kinds,limits,markdown} from './mechanism.mjs';
import {review} from './review.mjs';

export function prepare(m,s){
  const fingerprint=JSON.stringify([m.groups,m.results.filter(r=>r.doc).map(r=>[r.row.ref,r.doc.at,r.doc.digest,r.doc.code,r.doc.url])]);
  const scope=JSON.stringify([fingerprint,m.seedRefs]);
  if(s.mechanism?.scope!==scope)s.mechanism={scope,fingerprint,votes:new Map(),index:0};
  const view=align(m),session=s.mechanism;
  if(!view.pairs[session.index])session.index=0;
  return {view,session,export:()=>markdown(view,session.votes)};
}

export function panel({view:v,session:s},proofs,mark,next){
  const pair=v.pairs[s.index];
  const source=f=>`<div class="mc-quote"><div><button class="link" data-proof="${proofs.push({u:f,h:f.h})-1}" title="核对原文上下文">
    ${ico('FileText')}${esc(f.ref+' · '+f.h.label)}${ico('ChevronRight')}</button>
    <span class="${f.reason?'warn':'tiny'}">${esc(f.reason||(f.base?'研究起点':f.origin))}</span></div>
    <small>${esc(f.r.row.title)}</small><p>${mark(f.h.quote,f.h.within,f.h.term.length)}</p></div>`;
  const details=(id,label,items)=>!items.length?'':`<details id="${id}"><summary>${label} · ${items.length}</summary>${items.map(source).join('')}</details>`;
  const pending=v.pairs.filter(p=>!s.votes.has(p.id)).length;
  const vote=p=>s.votes.get(p.id)||'pending';
  const option=(p,i)=>`<option value="${i}" ${s.index===i?'selected':''}>${esc(`${i+1}. ${p.left.ref} ↔ ${p.right.ref}　${p.left.name} · ${decisions[vote(p)]}`)}</option>`;
  const row=([key,label])=>{
    const a=pair.left[key],b=pair.right[key];
    return `<div class="mc-dimension ${a&&b&&a!==b?'mc-changed':''}"><span>${label}</span><span>${esc(a||'未定位')}</span><span>${esc(b||'未定位')}</span></div>`;
  };
  return `<section id="ivMechanism"><div class="mc-nav"><h3>${pair?`${kinds[pair.kind]} <small>${v.pairs.length} 组 · 待复核 ${pending}</small>`:esc(v.message)}</h3>
    ${pair?`<select id="mcPair" aria-label="切换原文对照组">${v.pairs.map(option).join('')}</select>`:next?`<button class="link" data-open-ref="${esc(next.r.row.ref)}">${ico('BookOpen')}下一份题录 · ${esc(next.r.row.ref)}${ico('ChevronRight')}</button>`:''}</div>
    ${pair?`<div class="mc-sources">${source(pair.left)}${source(pair.right)}</div>
      <div class="mc-comparison"><div class="mc-dimension"><b>要素</b><b>${esc(pair.left.ref)}</b><b>${esc(pair.right.ref)}</b></div>${dimensions.map(row).join('')}</div>
      <div class="mc-result"><p><strong>${esc(pair.difference)}</strong> ${esc(pair.proposal)}</p><p><b>判别实验 · 未执行</b>　${esc(pair.experiment)}</p></div>
      <div class="mc-votes" role="group" aria-label="人工复核"><span>人工复核 · 仅本页</span>${Object.entries(decisions).map(([key,label])=>
        `<button data-vote="${key}" aria-pressed="${vote(pair)===key}">${ico(({pending:'RotateCcw',comparable:'Check',different:'X'})[key])}${label}</button>`).join('')}</div>`:
      `<p class="tiny">${v.eligible.length?'以下仅为单篇线索，不能作成对判断。':'未定位可成对核查的动作。'}</p>${v.eligible.slice(0,3).map(source).join('')}${details('mcRest','其他单篇线索',v.eligible.slice(3))}`}
    ${details('mcCautions','语境待核 · 不参与配对',v.cautions)}<p class="tiny mc-note">${esc(limits(v))} 人工标记不改变反证排序。</p></section>`;
}

export function example(){
  const groups=[['分块压缩']];
  const papers=[['P01','按需压缩','若大小超过阈值，对矩阵执行分块压缩，然后归一化。'],
    ['P02','Selective compression','When the size exceeds the threshold, we compress the matrix block by block, then normalize it.'],
    ['P03','固定频率对照','每步对矩阵执行分块压缩，然后归一化。我们不使用大小筛选来决定分块压缩。']];
  const results=papers.map(([ref,title,text])=>review({ref,title:'合成论文 · '+title,ids:['R1'],relation:'直接反查',url:'',sources:[]},
    {ref,kind:'excerpt',paper:{parts:[{label:'正文第 1 段',text}]}},groups));
  const idea={title:'合成示例 · 触发条件对照',hits:['R1'],screen:{failed:[]}};
  return {input:{topic:'虚构材料，不能作为查新证据',idea,groups,results,example:true},text:papers.map(([ref,,text])=>ref+' · '+text).join('\n\n')};
}

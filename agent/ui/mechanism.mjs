// Independent retrieval layer: no changes to literal counts or the counterevidence rank.
import {negative,paragraphs,sentences} from './review.mjs';
import {related} from './innovation.mjs';

// Bind rules to the chosen features, never to every mention of an optimizer in a document.
const rules=[
  ['分块压缩',/分块压缩|按块压缩|分块式压缩|逐块压缩|\b(?:block[ -]?wise compress(?:ion|ing|es|ed)?|compress(?:es|ing|ed|ion)?\b.{0,54}?\b(?:block by block|in blocks|blockwise))\b/i],
  ['大小筛选',/大小筛选|按大小筛选|根据文件大小筛选|\bsize[ -](?:based[ -])?(?:screening|filter(?:ing)?)\b/i],
  ['正交化',/正交化|\borthogonali[zs](?:ation|e[ds]?|ing)\b|\bproject(?:s|ed|ing)?\b.{0,40}?\bonto the orthogonal group\b/i],
  ['逆四次方根',/逆四次方根|四次方根的逆|\binverse (?:fourth|4th)[ -]root\b|\bnegative (?:one[ -])?quarter power\b/i],
  ['Newton–Schulz 迭代',/牛顿[·－–—-]?舒尔[茨兹]|\bnewton[ ‐‑–—-]+schulz\b/i],
  ['梯度裁剪',/梯度裁剪|裁剪梯度|\b(?:gradient clipping|clip(?:s|ped|ping)? (?:the )?gradients?)\b/i],
  ['梯度累积',/梯度累积|累加梯度|\b(?:gradient accumulation|accumulat(?:e[sd]?|ing) (?:the )?gradients?)\b/i],
  ['动量更新',/动量更新|更新动量|\b(?:momentum updates?|updat(?:e[sd]?|ing) (?:the )?momentum)\b/i],
  ['Adam',/\badam\b(?![ ‐‑–—-]+(?:w|s)\b)|\badaptive moment estimation\b/i],
  ['Muon',/\bmuon\b/i],['Shampoo',/\bshampoo\b/i]
];
const objects=[['更新矩阵',/更新矩阵|\bupdate matri(?:x|ces)\b/i],['权重矩阵',/权重矩阵|\bweight matri(?:x|ces)\b/i],
  ['梯度矩阵',/梯度矩阵|\bgradient matri(?:x|ces)\b/i],['向量参数',/向量参数|\bvector(?:[ -]valued)? parameters?\b/i],
  ['矩阵参数',/矩阵参数|\bmatrix(?:[ -]valued)? parameters?\b/i],['矩阵',/矩阵|\bmatri(?:x|ces)\b/i],
  ['梯度',/梯度|\bgradients?\b/i],['权重',/权重|\bweights?\b/i],['动量',/动量|\bmomentum\b/i],['更新量',/更新量|\bupdates?\b/i]];
const conditions=[['大小超过阈值',/大小(?:超过|高于|大于)(?:阈值|门限)|\bsize (?:exceeds|is (?:above|greater than)) (?:the |a )?threshold\b/i],
  ['大小低于阈值',/大小(?:低于|小于)(?:阈值|门限)|\bsize (?:falls below|is (?:below|less than)) (?:the |a )?threshold\b/i],
  ['每步执行',/每(?:一)?步|\b(?:each|every) (?:training )?step\b/i]];
// Mask compound names first, so 'gradient matrix' is not counted as two competing objects.
function unique(text,table){
  let value='';
  for(const [name,pattern] of table){
    if(!pattern.test(text))continue;
    if(value)return null;
    value=name;text=text.replace(new RegExp(pattern.source,'gi'),' ');
  }
  return value;
}
const applied=/\b(?:we|our (?:method|algorithm))\b.{0,65}\b(?:use[sd]?|appl(?:y|ies)|employs?|adopts?|perform[sd]?|computes?|compress(?:es)?|orthogonali[zs]e[sd]?|project[sd]?|implement[sd]?|clip[sp]?|accumulate[sd]?|update[sd]?)\b|\b(?:is|are|was|were) (?:used|applied|computed|orthogonali[zs]ed|compressed)\b|使用|采用|基于|执行|进行|通过|计算|应用|选取|裁剪梯度|更新动量|累加梯度/i;
function caution(text,claim){
  const plain=text.replace(/([a-z])-\s+(?=[a-z])/gi,'$1');
  if(negative.test(plain)||/\b(?:exclud\w*|avoid\w*|lack\w*|fail\w*|instead of|rather than)\b|n['’]t\b|并非|而非|而不是|没有|不再|(?:不|未)(?:用|执行|进行|包括|计算|引入|涉及)|避免/i.test(plain))return '疑似否定';
  if(/\b(?:otherwise|else|unless|whereas|instead|while|but|however)\b|否则|除非|反之|而是|但(?:是)?|相反/i.test(plain))return '分支或主体待核';
  if(/\b(?:compar\w+|baseline\w*|versus|vs|outperform\w*|against|e\.g|for example|such as|as in)\b|比较|对比|对照|基线|优于|例如|比如|相比/i.test(plain))return '比较或举例';
  if(/\b(?:may|might|would|could|should|can|possibly|hypothes\w*|potential\w*|future|whether|propose to|plan to)\b|可能|未来|可以|或许|拟采用|设想|计划|是否|[?？]/i.test(plain))return '假设或计划';
  if(/\b(?:prior work|previous work|existing methods?|related work|et al|references)\b|已有研究|前人|相关工作|文献\s*\[|\[\d+(?:[,–-]\s*\d+)*\]|[（(][^)）]{0,60}\b(?:19|20)\d{2}[a-z]?\s*[)）]/i.test(plain))return '引用或背景';
  if(!applied.test(plain)&&!(claim&&/\b(?:comprising|using|applying|performing)\b|包括|包含/i.test(plain)))return '动作待核';
  return '';
}

function sequence(text,hit){
  const norm=/归一化|\bnormali[zs](?:ation|e[ds]?|ing)\b/i.exec(text);
  if(!norm)return '';
  const earlier=hit.index<norm.index;
  const between=text.slice(earlier?hit.index+hit[0].length:norm.index+norm[0].length,earlier?norm.index:hit.index);
  if(!/然后|之后|再|随后|\b(?:then|followed by|before|after)\b/i.test(between))return '';
  return earlier!==/\bafter\b/i.test(between)?'动作 → 归一化':'归一化 → 动作';
}
function features(groups){
  return groups.map(group=>{
    const rule=rules.find(([,re])=>group.some(x=>re.test(x)));
    const aliases=group.filter(x=>!rule?.[1].test(x)).map(Lens.expression);
    return {name:rule?.[0]||group[0],group,match(text){
      const hit=rule?.[1].exec(text);
      if(hit)return {hit,origin:'领域规则'};
      for(const pattern of aliases){const hit=pattern.exec(text);if(hit)return {hit,origin:group.length>1?'自定义词组':'原词'};}
    }};
  });
}

// Never inherit a condition from another claim, even when the literal view has a valid chain.
function extract(r,base,queries,stats){
  const parts=r.units?r.units.map(u=>({label:`权利要求 ${u.number}`,number:u.number,text:u.text})):paragraphs(r.row,r.doc);
  const frames=new Map();
  for(const part of parts)for(const {words,pos} of sentences(part)){
    if(words.length>480){stats.long++;continue;}
    for(const q of queries){
      const found=q.match(words);if(!found)continue;
      const {hit,origin}=found,object=unique(words,objects),trigger=unique(words,conditions);
      const reason=caution(words,part.number)||(object===null||trigger===null?'对象或条件待核':'');
      const h={...part,start:pos+hit.index,offset:(part.offset||0)+pos+hit.index,term:hit[0],within:hit.index,quote:words};
      const f={r,ref:r.row.ref,base,name:q.name,group:q.group,origin,h,reason,
        object:reason?'':object,trigger:reason?'':trigger,order:reason?'':sequence(words,hit)};
      const signature=JSON.stringify([q.group,part.number,reason,f.object,f.trigger,f.order]);
      if(frames.has(signature)){stats.repeated++;continue;}
      frames.set(signature,f);
    }
  }
  return [...frames.values()];
}
export const kinds={similar:'做法可能相近',different:'条件或步骤有别',incomplete:'信息不足'};
export const decisions={pending:'待复核',comparable:'可比对',different:'有区别'};
export const dimensions=[['object','对象'],['trigger','触发条件'],['order','执行顺序']];
function pairOf(left,right){
  const changed=dimensions.filter(([k])=>left[k]&&right[k]&&left[k]!==right[k]);
  const gaps=dimensions.filter(([k])=>!!left[k]!==!!right[k]||k==='object'&&!left[k]);
  const kind=changed.length?'different':gaps.length?'incomplete':'similar';
  const difference=[...changed.map(([k,label])=>`${label}：${left[k]} / ${right[k]}`),...gaps.map(([,label])=>`${label}待补`)].join('；')||'已提取的要素相符，公式与参数仍待核。';
  const [key,label]=changed[0]||[];
  const variable=key?`仅切换${label}（${left[key]} / ${right[key]}）`:'仅替换两种写法对应的实现';
  const experiment=kind==='incomplete'?`先补齐${gaps.map(([,label])=>label).join('、')}，再做单因素对照，不能把缺失当区别。`:
    `固定输入、预算和随机种子，${variable}，对照逐步输出和耗时。若差异未达到预设幅度，撤回该项改进主张。`;
  const proposal=key?`检验「${left.name}」的${label}能否解释收益，先排除其余差异。`:kind==='similar'?
    `暂缓将「${left.name}」单独列为创新点，核对两个实现能否互换。`:'暂不提出改进，先核实原文。';
  const id=JSON.stringify([left.group,...[left,right].map(f=>[f.ref,f.base,f.r.doc.digest,f.r.doc.at,f.h.label,f.h.offset,f.h.quote])]);
  return {id,left,right,kind,difference,proposal,experiment};
}

export function align(m){
  const stats={long:0,repeated:0,extra:0},queries=features(m.groups);
  const sources=m.read.map(r=>({r,base:m.seedRefs.includes(r.row.ref)})).sort((a,b)=>Number(b.base)-Number(a.base));
  const frames=sources.flatMap(s=>extract(s.r,s.base,queries,stats));
  const eligible=frames.filter(f=>!f.reason),cautions=frames.filter(f=>f.reason),pairs=[];
  for(let i=0;i<eligible.length;i++)for(let j=i+1;j<eligible.length;j++){
    const a=eligible[i],b=eligible[j];
    if(a.group!==b.group||a.r===b.r||a.base&&b.base||related(a.r,b.r))continue;
    if(a.r.doc.url&&a.r.doc.url===b.r.doc.url)continue;
    if(a.r.doc.paper?.pmcid&&a.r.doc.paper.pmcid===b.r.doc.paper?.pmcid)continue;
    if(pairs.length===48){stats.extra++;continue;}
    pairs.push(pairOf(a,b));
  }
  const message=!m.groups.length?'缺少技术词':!m.read.length?'尚无可比对正文或权项':!m.external.length?'缺少外部原文':
    !pairs.length?'尚未定位两份独立材料中的可比动作':`${pairs.length} 组候选`;
  return {pairs,eligible,cautions,message,stats};
}

export const limits=v=>`本机规则 · 同句、单条权项。跳过长句 ${v.stats.long}，相同要素仅取首句 ${v.stats.repeated}，超出 48 组未列 ${v.stats.extra}。`;
export function markdown(v,votes=new Map()){
  const md=Evidence.md,out=['','## 机制对照 · 规则候选','',v.message+'。'+limits(v),'人工标记仅供复核，不改变反证排序，不证明技术等同。'];
  function quote(f){
    const h=f.h;
    out.push('- '+md(`${f.ref}${f.base?'（研究起点）':''} · ${h.label} · 偏移 ${h.offset} · ${f.origin}「${h.term}」${f.reason?' · '+f.reason:''}：${h.quote}`));
  }
  for(const p of v.pairs){
    out.push('',`### ${md(p.left.name)} · ${kinds[p.kind]} · 人工：${decisions[votes.get(p.id)]||decisions.pending}`,'');
    for(const f of [p.left,p.right]){quote(f);out.push('  '+md(dimensions.map(([k,label])=>label+'：'+(f[k]||'未定位')).join('；')));}
    out.push('',md(p.difference),'',md(p.proposal),'','判别实验（未执行）：'+md(p.experiment));
  }
  if(!v.pairs.length&&v.eligible.length){out.push('','### 单篇线索 · 不作成对判断','');v.eligible.forEach(quote);}
  if(v.cautions.length){out.push('','### 语境待核 · 未参与配对','');v.cautions.forEach(quote);}
  return out.join('\n');
}

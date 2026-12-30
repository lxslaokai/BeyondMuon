// One source at a time. A patent's union of keywords is never an evidence unit.
import {labels} from './review.mjs';

const clean=s=>String(s??'').trim();
const norm=s=>clean(s).normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]+/gu,'');
const arxiv=s=>clean(s).match(/^(?:(?:https?:\/\/)?(?:www\.)?arxiv\.org\/(?:abs|pdf)\/|arxiv:\s*)?(\d{4}\.\d{4,5})(?:v\d+)?(?:\.pdf)?(?:[?#].*)?$/i)?.[1];
const doi=s=>clean(s).toLowerCase().replace(/^(?:https?:\/\/(?:dx\.)?doi\.org\/|doi:\s*)/,'').match(/^10\.\d{4,9}\/\S+$/)?.[0];
const same=(a,b)=>!!a&&a===b;
function related(a,b){
  return same(a.doc?.digest,b.doc?.digest)||same(a.doc?.code,b.doc?.code)||same(a.row.url,b.row.url)||
    same(arxiv(a.row.url),arxiv(b.row.url))||same(doi(a.row.url),doi(b.row.url))||
    (!a.row.ref.startsWith('T')&&!b.row.ref.startsWith('T')&&same(norm(a.row.title),norm(b.row.title)));
}
function baseline(r,topic,base){
  return r.row.ref===base||(!r.row.ref.startsWith('T')&&same(norm(topic),norm(r.row.title)))||same(arxiv(topic),arxiv(r.row.url))||
    same(doi(topic),doi(r.row.url))||same(clean(topic).toUpperCase(),r.doc?.code);
}
const rank=(a,b)=>b.count-a.count||b.strength-a.strength||Number(a.mixed)-Number(b.mixed)||
  Number(b.direct)-Number(a.direct)||a.ref.localeCompare(b.ref)||a.number-b.number;
// Keep the literal V9.5 witness, but quarantine explicit examples and comparisons.
function qualify(hit){
  const h=hit.positive;if(!h)return hit;
  const before=h.quote.slice(0,h.within),after=h.quote.slice(h.within+h.term.length);
  const example=/(?:\b(?:as in|such as|e\.g\.|for example|versus|vs\.?|compared (?:with|to)|outperforms?|against)\s*(?:an? |the )?|例如|比如|优于|相较于)\s*$/i;
  const comparison=/\b(?:compare|compares|comparing|comparison of)\b[^.;。；]{0,75}$|(?:对比|比较)[^。；]{0,40}$/i;
  const versus=/^\s*(?:\b(?:versus|vs\.?|outperforms?|as (?:a |the )?baseline)\b|作为(?:基线|对照)|相比)/i;
  return example.test(before)||comparison.test(before)||versus.test(after)?{...hit,positive:null,comparison:h}:hit;
}
function units(r,isBase){
  const ref=r.row.ref;
  return (r.units||[r]).map(u=>{
    const chain=!!r.units&&u.count>u.own;
    const path=chain?u.path.join(' → '):u.number;
    const label=r.units?`权利要求 ${path}`:r.state==='sentence'?'同句':r.state==='paper'?'同篇分处':'正文';
    const hits=u.hits.map(qualify),mixed=hits.some(h=>h.negative||h.comparison);
    return {r,ref,isBase,id:ref+(u.number?':'+u.number:''),number:u.number||0,label,hits,count:hits.filter(h=>h.positive).length,mixed,
      strength:r.units?(chain?2:3):r.state==='sentence'?3:1,direct:r.row.relation==='直接反查'};
  }).sort(rank);
}

// Search every unit (including non-winning claims and the seed) before suggesting a pair.
function findPair(all,groups){
  const positive=(u,i)=>u.hits[i].positive&&!u.hits[i].negative;
  for(let i=0;i<groups.length;i++)for(let j=i+1;j<groups.length;j++){
    if(all.some(u=>[i,j].every(k=>u.hits[k].positive||u.hits[k].comparison)))continue;
    for(const a of all){
      if(!positive(a,i))continue;
      const b=all.find(u=>positive(u,j)&&!related(a.r,u.r));
      if(b)return {features:[i,j],refs:[a.ref,b.ref],sources:[a,b]};
    }
  }
  return null;
}

export function minimum(metric,value){
  const raw=clean(value);
  return clean(metric)&&/^(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i.test(raw)&&Number.isFinite(+raw)&&+raw>0?+raw:null;
}
export const proposed=(settings,word)=>Object.hasOwn(settings.actions||{},word)?clean(settings.actions[word]):'';
function experiment(features,settings,gap){
  const metric=clean(settings.metric),lower=settings.direction==='lower',threshold=minimum(metric,settings.threshold);
  const [a,b]=(gap?.features||[0,1]).map(i=>features[i]?.action);
  const arms=b?['00 · 两项都关',`10 · 仅 ${a}`,`01 · 仅 ${b}`,'11 · 两项同时开启']:
    ['0 · 原流程',`1 · 增加 ${a}`];
  const benefit=lower?'对照值 − 方案值':'方案值 − 对照值';
  const decision=threshold!==null?`${metric} 的目标是${lower?'降低':'提高'}至少 ${threshold}。按配对种子计算收益（${benefit}）。若平均收益的 95% 置信区间上界低于 ${threshold}，否定该幅度；跨过阈值则证据不足。`:
    `先登记${metric?`「${metric}」的${lower?'降低':'提高'}幅度`:'主指标、方向'}和最小有效差值，不得看完结果再设门槛。`;
  return {threshold,arms,controls:`${clean(settings.condition)||'在预先指定的输入条件下'}，固定数据划分、模型、计算与调参预算，配对使用相同种子。先在验证集锁定配置与对照，再评估留出集，报告逐次结果和额外成本。`,
    ablations:features.map(f=>`从完整方案中单独去掉「${f.action}」，其余步骤不变；若效果保持，撤回该项必不可少的说法。`),
    reject:decision+(b?' 预先指定 11 对 00 为主比较；另对比 10、01。将各组指标统一为越大越好，若交互量 (11 − 10) − (01 − 00) 的区间上界不大于零，撤回正协同假设。':' 主比较为 1 对 0。'),
    note:'仅对可独立开关的动作执行；若某项只是指标或方法名称，先改写为操作。其余因素保持一致。'};
}

export const boundary='词语重合不代表技术等同。未定位不证明首创，以下内容不是授权结论。';
export const ordering='每份材料取最强单元。疑似否定、比较或举例不计入肯定词组数。同数时同句或单项优先，其次单链、同篇分处，再看语境提示和查询关系。';
export function analyze({topic,idea,groups,results,settings={},errors={},history=[]}){
  const bases=results.filter(r=>baseline(r,topic,settings.base));
  const isBase=r=>bases.some(b=>b===r||related(b,r));
  const read=results.filter(r=>r.doc&&!['empty','unparsed'].includes(r.state));
  const external=read.filter(r=>!isBase(r));
  const bySource=read.map(r=>units(r,isBase(r))),all=bySource.flat().sort(rank);
  const best=bySource.map(list=>list[0]).sort(rank);
  const ranked=best.filter(u=>!u.isBase&&u.count>0),lead=ranked[0]||null;
  const cautions=all.filter(u=>!u.count&&u.mixed);
  const focus=all.find(u=>u.id===settings.focus)||lead||cautions[0]||best[0]||null;
  const rows=groups.map((g,i)=>{
    const term=g.join(' / '),hit=focus?.hits[i]||{positive:null,negative:null};
    const action=proposed(settings,g[0])||g[0];
    const question=!focus?'补入正文或编号权项':hit.comparison?'区分实际步骤与举例或对照方法':hit.negative?'核对否定对象、例外和适用条件':
      hit.positive?'核对执行主体、条件和先后顺序':'核对近义表述与未提取范围';
    return {term,action,hit,question};
  });
  const gap=findPair(all,groups),trial=read.length&&groups.length?experiment(rows,settings,gap):null;
  const failed=idea.screen.failed||[];
  const sources=results.map(r=>({r,base:isBase(r),error:errors[r.row.ref]||''}));
  const missing=rows.filter((_,i)=>!lead?.hits[i].positive).map(x=>x.action);
  const common=rows.filter((_,i)=>lead?.hits[i].positive).map(x=>x.term);
  const seedRefs=read.filter(isBase).map(r=>r.row.ref);
  const condition=clean(settings.condition),effect=clean(settings.effect);
  const pair=gap?.features.map((x,i)=>`${rows[x].action}（${gap.refs[i]} · ${gap.sources[i].label}）`).join(' 与 ');
  const headline=!rows.length?'先明确要比对的技术动作':!read.length?'尚无可比对原文':!external.length?'缺少外部对照原文':
    !lead?'外部原文未定位肯定用法':!missing.length?`优先核对 ${lead.ref} 的完整语境`:`先核对 ${lead.ref}，还有 ${missing.length} 项待查`;
  const next=!rows.length?'技术词为空，暂不生成实验。':!read.length?'题录和摘要不进入差异表。':
    !external.length?`${seedRefs.join('、')} 是研究起点，不计入外部反证。`:
    !lead?'补查同义词和上下文，不能据此排除已有方案。':`${lead.label} · ${lead.count}/${rows.length} 项有肯定线索${lead.mixed?'，另有语境待核':''}。`;
  const suggestions=[];
  if(failed.length)suggestions.push(`补查 ${failed.join('、')}，失败查询不按零结果处理。`);
  if(!read.length||!rows.length)suggestions.push(!read.length?'先取得对应原文，再比较方法；不要把摘要改写为差异。':'先把方法拆成可检索的操作。');
  else{
    if(lead)suggestions.push(missing.length?`收窄：不单独主张 ${lead.ref} 已出现的「${common.join('、')}」。先反查「${missing.join('、')}」如何改变前一步的输出。`:
      `暂缓原组合：逐项复核 ${lead.ref} 的${lead.label}。若对象、条件与执行顺序也一致，撤回该组合的独创主张，改测相同成本下的适用边界。`);
    else suggestions.push(`将「${rows[0].action}」写成输入、触发条件和输出均明确的操作；先补独立来源，再判断能否作为区别。`);
    if(gap)suggestions.push(`替代假设：${pair} 分别有线索。在已读单元中未见两者同时肯定命中；验证同时启用是否优于各自单用，不能把两份出处合为一份。`);
    else if(rows.length>1)suggestions.push('没有满足双来源条件的候选组合。先对照单项和组合效应，不新增拼接主张。');
    suggestions.push(`改写为可检验假设：在${condition||'待限定的输入条件'}下，${rows.map(x=>x.action).join('、')}能否${effect||'产生可复测的收益'}？`);
  }
  const reasoning=[['对照起点',lead?`${lead.ref} · ${lead.r.row.title} · ${lead.label}。仅为优先核对对象，技术目的和公开时间未核。`:'缺少带肯定线索的外部材料，不能指定最接近的方案。'],
    ['区别与证据',lead?`已定位词语：${common.join('、')}。${missing.length?`本单元待查：${missing.join('、')}，还不能认定为区别特征。`:'尚未核实操作之间的关系，不能只凭词语判定方案相同。'}${lead.mixed?' 须复核比较、举例或否定语境。':''}`:'目前没有足够的外部原文支持区别判断。'],
    ['拟解决的问题',condition&&effect?`在${condition}下，如何${effect}？这是待验证目标，不是已证实效果。`:'待补输入条件与目标效果，避免把拟采用的手段写成技术问题。'],
    ['组合动机',gap?`分别复核 ${gap.refs.join(' 和 ')} 的输入输出能否衔接、是否存在明确组合建议或相反约束。`:'查找同一任务下采用这些步骤的明确提示、兼容条件与反向证据。仅凭词频不能断言有或没有技术启示。'],
    ['尚缺证据',`核实公开日期、原始版本、公报及同预算对照结果。${failed.length?'未完成查询：'+failed.join('、')+'。':''}`]];
  return {topic,idea,groups,results,settings,sources,failed,read,external,seedRefs,ranked,lead,all,cautions,focus,rows,gap,trial,headline,next,suggestions,reasoning,history};
}

export function cross(m){
  // Each displayed row is one ranked unit. Other claims can explain dispersion, never a joint match.
  const byRef=new Map();
  for(const u of m.all)if(!byRef.has(u.ref))byRef.set(u.ref,u);
  const rows=[...byRef.values()].sort((a,b)=>Number(a.isBase)-Number(b.isBase));
  const external=m.all.filter(u=>!u.isBase),n=m.groups.length;
  const complete=rows.filter(u=>!u.isBase&&u.count===n).map(u=>u.ref);
  const absent=m.rows.filter((_,i)=>!external.some(u=>u.hits[i].positive)).map(x=>x.term);
  const summary=!n?'尚未设定技术词。':!external.length?'没有可比对的外部原文。':
    complete.length?`${complete.join('、')} 在同一比对单元内有全部词的肯定线索，仍需核实动作关系。`:
    absent.length?`外部原文尚缺肯定线索：${absent.join('、')}。`:'线索分散在不同资料或独立权项，不能合并为同一披露。';
  return {rows,summary};
}

export function report(m){
  const md=Evidence.md,{idea,focus}=m;
  const cite=h=>`${h.label} · 偏移 ${h.offset}：${h.quote}`;
  const evidence=h=>[h.positive&&cite(h.positive),h.comparison&&'比较或举例 · '+cite(h.comparison),h.negative&&'疑似否定 · '+cite(h.negative)].filter(Boolean).join('；')||'未定位';
  const s=m.settings;
  const out=['# 创新与反证 · '+md(idea.title),'',`课题：${md(m.topic)} · 查询：${md(idea.hits.join(' / '))} · 未完成：${md(m.failed.join(' / ')||'无')}`,
    '',`拟议条件：${md(s.condition||'待补')} · 目标：${md(s.effect||'待补')} · 主指标：${md(s.metric||'待补')}${s.metric?(s.direction==='lower'?'（越低越好）':'（越高越好）'):''} · 最低改善幅度：${minimum(s.metric,s.threshold)??'待补'}`,
    '',`可比对 ${m.read.length}/${m.results.length} 份 · 外部 ${m.external.length} 份 · 研究起点：${md(m.seedRefs.join('、')||'未识别')}`,
    '',md(m.headline)+'。'+md(m.next),'',boundary,'','## 技术差异 · '+(focus?md(focus.ref+' · '+focus.label+(focus.isBase?' · 研究起点':'')):'暂无对照'),
    '','| 拟议动作 | 检索词 | 原文线索 | 待核差异 |','|---|---|---|---|'];
  for(const r of m.rows)out.push('| '+[r.action,r.term,evidence(r.hit),r.question].map(md).join(' | ')+' |');
  const comparison=cross(m);
  out.push('','## 交叉比对','',md(comparison.summary),'','每份可比对材料只列一个最强单元。分散判断另检查其余权项，研究起点不作外部反证。');
  if(m.groups.length&&comparison.rows.length){
    out.push('','| 来源与单元 | '+m.rows.map(x=>md(x.term)).join(' | ')+' |','|'+'---|'.repeat(m.rows.length+1));
    for(const u of comparison.rows)out.push('| '+[`${u.ref} · ${u.isBase?'研究起点':u.r.row.relation} · ${u.label}${u.r.state==='split'?' · 跨项分散':''}`,
      ...u.hits.map(evidence)].map(md).join(' | ')+' |');
  }
  if(m.history.length){
    out.push('','## 批次记录','', '仅本页当前思路的近期批次。历史读取结果不代表当前仍保留原文。');
    for(const batch of m.history){
      out.push('',...batch.map(e=>'- '+[e.at,e.ref,e.id,e.outcome||e.status,e.message].filter(Boolean).map(md).join(' · ')));
    }
  }
  out.push('','## 外部反证候选','',ordering,'');
  if(!m.ranked.length)out.push('暂无带肯定线索的外部候选。');
  const unit=u=>{
    out.push('',`### ${md(u.ref+' · '+u.label+' · '+u.r.row.title)}（${u.count}/${m.groups.length}）`,'');
    u.hits.forEach((h,i)=>out.push(`- ${md(m.rows[i].term)}：${md(evidence(h))}`));
  };
  m.ranked.forEach(unit);
  if(m.cautions.length){out.push('','## 语境待核 · 不作肯定反证');m.cautions.forEach(unit);}
  if(m.gap){out.push('','## 组合假设的独立出处');m.gap.sources.forEach(unit);}
  out.push('','## 修改建议','',...m.suggestions.map(x=>'- '+md(x)));
  if(idea.risk)out.push('','原思路风险提示（未核实）：'+md(idea.risk));
  out.push('','## 创造性讨论草稿','',...m.reasoning.map(([k,v])=>`- **${k}**：${md(v)}`),'','## 判别实验 · 未执行','');
  const t=m.trial;
  if(t)out.push(md(t.note),'',md(t.controls),'',...t.arms.map(x=>'- '+md(x)),'','逐项消融：','',...t.ablations.map(x=>'- '+md(x)),'',md(t.reject));
  else out.push('需先取得可比对原文并设定技术词。');
  if(idea.test)out.push('','原思路实验建议（未执行）：'+md(idea.test));
  out.push('','## 材料与检索边界','','原句偏移以提取页、段或权项内的 UTF-16 代码单元计，从零开始。索引权项以公报为准。');
  for(const {r,base,error} of m.sources){
    const {row,doc}=r;
    out.push('', '- '+[row.ref,base?'研究起点':row.relation,row.ids.join('/'),row.title,row.year,labels[r.state],r.coverage,
      error&&'读取失败：'+error,doc?.code,doc?.identity,doc?.at,doc?.digest&&'SHA-256：'+doc.digest].filter(Boolean).map(md).join(' · '));
    for(const url of new Set([row.url,doc?.url]))if(/^https?:\/\/[^<>\s]+$/.test(url))out.push(`  <${url}>`);
  }
  return out.join('\n');
}

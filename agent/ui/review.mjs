// Only use original text obtained for this reference. Metadata is for navigation, never evidence.
export const labels={unread:'尚无原文',empty:'无可比对正文',unparsed:'权项待分段',partial:'部分技术词命中',
  none:'未定位肯定用法',sentence:'同句命中全部词',paper:'同一论文分处命中',claim:'同一权项命中全部词',
  chain:'单一引用链命中全部词',split:'分散在不同权项',distributed:'仅分散命中',ready:'已读取，待选技术词'};
export const draft=idea=>idea.screen.features.map(g=>g.term).join('\n');

export function scope(data,idea){
  const assigned=new Set(data.ideas.flatMap(v=>v.hits));
  const good=new Set(data.trace.filter(t=>!t.error).map(t=>t.id));
  return data.papers.concat(data.patents).flatMap(row=>{
    const ids=row.hits.filter(id=>good.has(id)&&(idea.hits.includes(id)||!assigned.has(id)));
    if(!ids.length)return [];
    const relation=ids.some(id=>idea.hits.includes(id))?'直接反查':'主题参照';
    return [{...row,relation,ids}];
  });
}

const fields=[['方法',Lens.dimensions[0][1]],['公式',Lens.dimensions[1][1]],
  ['算法步骤',/\balgorithm\s*\d+|\bstep\s*\d+|\bpseudocode\b|算法\s*\d+|步骤\s*[一二三四五六七八九十\d]|伪代码/i],
  ['实验',/\b(?:experiments?|ablation|benchmark|evaluation|experimental results)\b|实验|消融|对照组|评估结果/i]];
export const negative=/\b(?:no|not|without|never|cannot|neither|unlike|excluding|avoids?|fail(?:ed|s)?|lack(?:s|ing)?)\b|不(?:采用|使用|含|包含|支持|能|需要)|未(?:采用|使用|包含|通过|引入)|无需|排除|失败|反例/i;
export const reviewScope=(groups,results)=>JSON.stringify([groups,results.filter(r=>r.doc).map(r=>[r.row.ref,r.doc.at,r.doc.digest,r.doc.code,r.doc.url])]);
const count=hits=>hits.filter(h=>h.positive).length;
const blank=groups=>groups.map(()=>({positive:null,negative:null}));
const merge=rows=>rows[0].map((_,i)=>({positive:rows.find(r=>r[i].positive)?.[i].positive||null,
  comparison:rows.find(r=>r[i].comparison)?.[i].comparison||null,
  negative:rows.find(r=>r[i].negative)?.[i].negative||null}));

// Select literal and context-qualified witnesses independently, before any same-sentence preference.
function comparison(h){
  const before=h.quote.slice(0,h.within).replace(/([a-z])-\s+(?=[a-z])/gi,'$1'),after=h.quote.slice(h.within+h.term.length);
  const example=/(?:\b(?:as in|such as|e\.g\.|for example|versus|vs\.?|compared (?:with|to)|outperforms?|against)\s*(?:an? |the )?|例如|比如|优于|相较于)\s*$/i;
  const compared=/\b(?:compare|compares|comparing|comparisons? (?:of|between|with|against|across))\b[^.;。；]{0,75}$|(?:对比|比较)[^。；]{0,40}$/i;
  const versus=/^\s*(?:\b(?:versus|vs\.?|outperforms?|as (?:a |the )?baseline)\b|作为(?:基线|对照)|相比)/i;
  return example.test(before)||compared.test(before)||versus.test(after);
}

export function paragraphs(row,doc){
  const p=doc.paper;
  if(doc.kind==='excerpt')return p.parts.filter(x=>/^正文第 /.test(x.label));
  return p.textPages.flatMap(x=>{
    const start=x.text.toLowerCase().startsWith(row.title.toLowerCase())?row.title.length:0;
    return (x.bodyRanges??x.analysisRanges??[[0,x.text.length]]).flatMap(([a,b])=>{
      const lo=Math.max(start,a),text=x.text.slice(lo,b);
      return text.trim()?[{page:x.page,label:`第 ${x.page} 页`,text,offset:lo}]:[];
    });
  });
}

function witness(part,sentence,base,m){
  let from=Math.max(0,m.index-76);
  if(from>0){const gap=sentence.slice(from,m.index).search(/\s/);if(gap>=0)from+=gap;}
  while(from<m.index&&/\s/.test(sentence[from]))from++;
  const end=Math.min(sentence.length,Math.max(from+210,m.index+m[0].length+42));
  return {label:part.label,page:part.page,number:part.number,text:part.text,start:base+m.index,
    offset:(part.offset||0)+base+m.index,term:m[0],quote:sentence.slice(from,end).trim(),within:m.index-from};
}

function patterns(groups){
  return groups.map(g=>g.flatMap(s=>{
    const many=/\b(?:update|value|parameter|network|optimizer|matrix|model|root|method|gradient|node|step|layer|feature)$/i;
    const forms=many.test(s)?[s,s.match(/matrix$/i)?s.slice(0,-2)+'ces':s+'s']:[s];
    return forms.map(word=>new RegExp(Lens.expression(word).source+'(?!\\s+et\\s+al\\b)','i'));
  }));
}

export function* sentences(part){
  let base=0;
  for(const text of part.text.split(/(?<=[。！？!?；;\r\n])|(?<=\.)(?=\s+[^0-9\s])/)){
    const words=text.trimStart();base+=text.length;
    if(words)yield {words,pos:base-words.length};
  }
}

function scan(parts,terms,anchors=[]){
  const hits=blank(terms),qualified=blank(terms);let together=null,joint=null;
  for(const part of parts){
    for(const {words,pos} of sentences(part)){
      const adverse=negative.test(words);
      const local=[],affirmative=[];
      terms.forEach((group,j)=>{
        for(const pattern of group){
          const m=pattern.exec(words);if(!m)continue;
          const h=witness(part,words,pos,m);
          const before=words.slice(0,m.index).split(/\b(?:but|however|instead)\b|但(?:是)?|而是/i).at(-1);
          const after=words.slice(m.index+m[0].length);
          const caution=negative.test(before)||/^\s*(?:(?:is|was|were|are|does|did|do)\s+(?:not|never)\b|未|不|失败)/i.test(after);
          const key=caution?'negative':'positive';
          const technical=/\b(?:applies|incorporates|performs|computes|updates|propose|introduce|comprising)\b|提出|使用|包括/i;
          h.score=Number(technical.test(words))+Number(!/\bet al\b/i.test(words));
          if(!hits[j][key]||hits[j][key].score<h.score)hits[j][key]=h;
          if(!caution)local.push(h);
          const category=!caution&&comparison(h)?'comparison':key;
          if(category==='positive')affirmative.push(h);
          const applied=/\bwe\b[^.;]{0,60}\b(?:use|apply|adopt|implement|introduce|employ)\s+(?:an? |the )?$|(?:我们|本文).{0,24}(?:使用|采用|应用)$/i;
          h.contextScore=h.score+(category==='positive'&&applied.test(before)?3:0);
          if(!qualified[j][category]||qualified[j][category].contextScore<h.contextScore)qualified[j][category]=h;
          break;
        }
      });
      if(!together&&terms.length&&local.length===terms.length&&!adverse&&words.length<=480)together=local;
      if(!joint&&terms.length&&affirmative.length===terms.length&&!adverse&&words.length<=480)joint=affirmative;
      anchors.forEach((a,j)=>{
        const m=fields[j][1].exec(words);if(!m)return;
        const near=part.text.slice(pos+m.index,pos+m.index+170);
        const score=(/\d/.test(words)?1:0)+(words.length>30?1:0)+(!adverse?1:0)+
          (j===0&&/we (?:propose|introduce|develop)|our method|提出/i.test(words)?4:0)+
          (j===1&&/[=≈∝≔]/.test(words)?4:0)+(j===1&&/=.{2,115}\(\d{1,3}\)/.test(words)?5:0)+
          (j===2&&/\b(?:require|ensure|input|output)\s*:|(?:输入|输出)[:：]/i.test(near)?8:0)+
          (j===3&&/accuracy|loss|error|误差|准确率|损失/i.test(words)?4:0)+
          (j===3&&/(?:conduct|run|perform) (?:our |the )?experiments|\b(?:data ?sets?|experimental setup)\b|实验设置|数据集/i.test(words)?5:0);
        if(score>a.score)Object.assign(a,{score,hit:witness(part,words,pos,m),adverse});
      });
    }
  }
  if(together)together.forEach((h,i)=>hits[i].positive=h);
  if(joint)joint.forEach((h,i)=>qualified[i].positive=h);
  return {hits,same:!!together,count:count(hits),qualified,joint:!!joint};
}

function rights(doc,terms){
  let claims;
  try{claims=Lens.importClaims([],doc.code,'',doc.claims);}
  catch(e){return {state:'unparsed',coverage:e.message};}
  if(claims.some(c=>/[.。；;]\s*(?:claim\s+|权利要求\s*)?\d{1,4}\s*[.．、:：)）](?!\d)/i.test(c.text)))
    return {state:'unparsed',coverage:'疑似多条权项在同一行，编号边界待核'};
  const links=Lens.dependencies(claims);
  const parts=claims.map(c=>({text:c.text,label:`权利要求 ${c.number}`,number:c.number}));
  const scanned=parts.map(p=>scan([p],terms)),direct=scanned.map(r=>r.hits);
  const units=parts.map((part,i)=>{
    const path=links[i].path.map(j=>parts[j].number);
    const hits=merge(links[i].path.map(j=>direct[j]));
    const qualified=merge(links[i].path.map(j=>scanned[j].qualified));
    const label=links[i].status==='linked'?'引用关系 '+path.join(' → '):links[i].label;
    return {...part,label:part.label+' · '+label,hits,qualified,path,count:count(hits),own:count(direct[i])};
  });
  const best=units.slice().sort((a,b)=>b.count-a.count||b.own-a.own||a.path.length-b.path.length)[0];
  const union=merge(direct);
  const state=!terms.length?'ready':best.own===terms.length?'claim':best.count===terms.length?'chain':
    count(union)===terms.length?'split':best.count?'partial':'none';
  return {state,units,union,hits:best.hits,path:best.path,count:best.count,coverage:`${doc.code} · ${units.length} 条已分段权项`};
}

export function review(row,doc,groups){
  const base={row,hits:blank(groups),anchors:[],count:0,state:'unread',coverage:'仅题录或摘要'};
  if(!doc||row.ref!==doc.ref)return base;
  const terms=patterns(groups);
  if(doc.kind==='claims')return {...base,doc,...rights(doc,terms)};
  const parts=paragraphs(row,doc),p=doc.paper;
  const coverage=doc.kind==='pdf'?`${doc.local?'本机':'arXiv'} PDF · 提取 ${p.textPages.length}/${p.pages} 页 · 正文范围 ${new Set(parts.map(x=>x.page)).size} 页${p.clipped?' · 已截断':''}`:
    `开放正文节选 · ${parts.length} 段`;
  const anchors=fields.map(([name])=>({name,score:-1,hit:null}));
  const result=scan(parts,terms,anchors);
  const state=!parts.length?'empty':!terms.length?'ready':result.same?'sentence':
    result.count===groups.length?'paper':result.count?'partial':'none';
  return {...base,doc,...result,anchors,state,coverage};
}

export function summary(results,groups){
  const read=results.filter(r=>r.doc&&!['empty','unparsed'].includes(r.state));
  const full=read.filter(r=>groups.length&&r.count===groups.length);
  const missing=groups.filter((_,i)=>!read.some(r=>(r.union||r.hits)[i].positive));
  const state=!read.length?'unread':!groups.length?'ready':full.length?full[0].state:
    !missing.length?'distributed':missing.length===groups.length?'none':'partial';
  return {read,full,missing,state};
}

export function markdown(idea,groups,results,errors={}){
  const md=Evidence.md,totals=summary(results,groups);
  const out=['# 原文复核 · '+md(idea.title),'',`原查询：${idea.hits.join(' / ')} · 未完成：${idea.screen.failed.join(' / ')||'无'}`,
    '',`可比对 ${totals.read.length}/${results.length} 份 · ${labels[totals.state]} · 仅限已读材料，未命中不代表首创，命中不代表技术等同或可授权。`,
    '','技术词：'+groups.map(g=>md(g.join(' / '))).join('；'),'待补查：'+(totals.missing.map(g=>md(g[0])).join('、')||'请核对动作、顺序、条件和效果。')];
  const line=(term,h,negative=false)=>`- ${md(term)} · ${negative?'疑似否定 · ':''}${h?`${md(h.label)}（段或页内偏移 ${h.offset}）：${md(h.quote)}`:'未定位'}`;
  for(const r of results){
    const {row,doc}=r;
    if(!doc)continue;
    out.push('',`## ${row.ref} · ${md(row.title)}`,'',`${row.relation} · ${row.ids.join(' / ')} · ${md(r.coverage)} · ${labels[r.state]}`,
      '',`${md(doc.identity||'')} · ${md(doc.at||'')} · <${encodeURI(doc.url||row.url)}>`);
    if(doc.digest)out.push('','PDF SHA-256：'+doc.digest);
    if(r.state==='unparsed')continue;
    for(const unit of r.units||[r]){
      if(r.units)out.push('','### '+md(unit.label));
      unit.hits.forEach((hit,j)=>{
        out.push(line(groups[j][0],hit.positive));
        if(hit.negative)out.push(line(groups[j][0],hit.negative,true));
      });
    }
    r.anchors.forEach(a=>out.push(line(a.name,a.hit,a.adverse)));
  }
  out.push('','仅题录或未读：'+(results.filter(r=>!r.doc).map(r=>r.row.ref).join('、')||'无'));
  for(const [ref,message] of Object.entries(errors))out.push(`- ${md(ref)} 读取失败：${md(message)}`);
  return out.join('\n');
}

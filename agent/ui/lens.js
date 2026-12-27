'use strict';
// Reading aids stay in memory; only a separate confirmed archive action persists selected evidence.
const Lens=(()=>{
  const dimensions=[
    ['方法',/\b(?:we (?:propose|introduce|develop|present|apply|use)|our (?:method|model|approach)|algorithm|architecture|encoder|framework|optimizer)\b|提出|构建|采用|加权|选择|算法|模型/i,/method|approach|方法/i],
    ['公式',/\b(?:equation|formula|objective function|loss function)\b|\bEq\.\s*\(?\d|[\w\u0370-\u03ff)\]}]\s*[=≈∝≔]\s*\S|公式|目标函数|损失函数/i,/formulation|公式/i],
    ['数据',/\b(?:data ?sets?|corpus|cohort|samples?|participants?|patients?|subjects?|benchmark[s]?|train(?:ing)? set|test set)\b|数据集|样本|受试者|患者|语料|训练集|测试集|个方向|种子/i,/dataset|data set|数据集/i],
    ['指标',/\b(?:accuracy|precision|recall|specificity|sensitivity|F[- ]?1|AUC|AUROC|RMSE|MAE|MSE|perplexity|BLEU|ROUGE|mAP|IoU|error|loss)\b|准确率|精确率|召回率|损失|误差|降幅|耗时|延迟/i,/result|metric|结果|指标/i],
    ['消融',/\b(?:ablat(?:ion|ions|e|ed)|remov(?:e|ing|al of) (?:the|our)|without (?:the|our)|w\/o)\b|消融|去掉|去除|移除|仅替换|只改变/i,/ablation|消融/i],
    ['局限',/\b(?:limitations?|limited (?:by|to)|fail(?:s|ed|ure)?|drawbacks?|future work|cannot|did not|does not|single[- ]site)\b|局限|不足|仅限|不能|不支持|失败|反例|未通过|仍需|尚未|不证明|不代表/i,/limitation|discussion|局限|讨论/i]
  ];
  const labels=dimensions.map(d=>d[0]);
  const verdicts={pending:'待核对',keep:'保留待验证',narrow:'缩小主张',reject:'撤回主张'};
  const states={together:'同一资料命中全部特征',chain:'同一权项引用链命中全部特征',distributed:'仅在多份资料或不同权项中分散命中',incomplete:'部分或全部特征未命中',unavailable:'没有可比对的原文'};
  const claimLimit=24;
  const sessions=new WeakMap(), matrices=new WeakMap();
  const clearVerdict=s=>Object.assign(s,{verdict:'pending',reason:'',source:''});
  function session(papers){
    if(!sessions.has(papers))sessions.set(papers,clearVerdict({groups:[],claims:[],draft:'',field:0,tab:'read'}));
    return sessions.get(papers);
  }
  function inherit(previous,next,same){
    if(!sessions.has(previous)||previous===next)return;
    const old=session(previous), value={...old,claims:old.claims.slice()};
    sessions.set(next,same?value:clearVerdict(value));
  }
  // PDF page witnesses use pN, not a fabricated model citation. Keep a literal source substring.
  function passages(p,i){
    const parts=(p.parts||[]).map((x,j)=>({...x,ref:`${i+1}.${j+1}`,weight:/摘要|abstract/i.test(x.label)?0:4}));
    const pages=(p.textPages||[]).flatMap(x=>(x.analysisRanges||[[0,x.text.length]]).map(([a,b])=>({
      ref:`${i+1}:p${x.page}`,page:x.page,text:x.text.slice(a,b),label:`第 ${x.page} 页 · 本机索引`,weight:2})));
    return parts.concat(pages);
  }
  function witness(x,text,at,width){
    const start=Math.max(0,Math.min(at-66,text.length-210));
    const quote=text.slice(start,Math.max(start+210,at+width)).trim();
    return {ref:x.ref,label:x.label,page:x.page,quote,
      caution:/\b(?:not|no|without|never|cannot|failed|fails|excluded)\b|不(?:采用|使用|包含|支持|能)|未(?:采用|使用|包含|通过)|失败|反例/i.test(quote)};
  }
  function matrix(papers){
    if(matrices.has(papers))return matrices.get(papers);
    const result=papers.map((p,i)=>{
      const scores=labels.map(()=>-1), hits=labels.map(()=>null);
      for(const x of passages(p,i)){
        for(const sentence of x.text.split(/(?<=[。！？!?；;])|(?<=\.)\s+(?=[^0-9])|[\r\n]+/)){
          const text=sentence.trim();if(text.length<6)continue;
          dimensions.forEach(([,pattern,section],j)=>{
            const m=pattern.exec(text);if(!m)return;
            const adverse=j===5&&/失败|未通过|反例|\bfail(?:ed|ure|s)?\b/i.test(text);
            const primary=adverse&&/主(?:假设|判据|要终点)|primary (?:endpoint|hypothesis|outcome)/i.test(text);
            const score=x.weight+(section.test(x.label)?3:0)+(j===3&&/\d/.test(text)?2:0)+
              (primary?4:adverse?2:0)+(text.length>=24?1:0);
            if(score>scores[j]){scores[j]=score;hits[j]=witness(x,text,m.index,m[0].length);}
          });
        }
      }
      return hits;
    });
    matrices.set(papers,result);return result;
  }
  function parse(value){
    const groups=value.split(/\r?\n/).map(s=>s.trim()).filter(Boolean).map(line=>line.split('|').map(t=>t.trim()));
    if(!groups.length||groups.length>6)throw Error('需要 1 至 6 行技术特征。');
    const used=new Set();
    for(const group of groups){
      if(group.length>4)throw Error('同一特征最多 4 个同义词。');
      for(const word of group){
        const k=word.toLowerCase().replace(/[\s‐‑–—-]+/g,' ');
        if(!word||word.length>80||used.has(k))throw Error('每个词限 1 至 80 字符，不能留空或重复。');
        used.add(k);
      }
    }
    return groups;
  }
  function claim(publication,number,body){
    const id=publication.trim().toUpperCase().replace(/[ -]/g,''),text=body.trim();
    if(!/^[A-Z]{2}\d{4,16}[A-Z]\d{0,2}$/.test(id)||!/^\d{1,4}$/.test(number)||+number<1||text.length<12||text.length>4000)
      throw Error('请核对公开号（含文献种类代码）、权项号和 12 至 4000 字符的原文。');
    return {id,number:+number,text};
  }
  // Validate the complete paste before replacing the session's claim array.
  function importClaims(existing,publication,number,body){
    const text=body.trim().replace(/^(?:权\s*利\s*要\s*求\s*书|claims)\s*[:：]?\s*\r?\n/i,'').trim();
    const markers=[...text.matchAll(/^[ \t]*(?:权利要求\s*|claim\s+)?(\d{1,4})[ \t]*[.．、:：)）](?!\d)[ \t]*/gim)];
    if(number&&markers.length)throw Error('原文已带编号，请留空编号栏后批量导入。');
    if(!number&&(!markers.length||markers[0].index!==0))throw Error('每项请以 1. 或 2、等编号另起一行。单条无编号原文请填写编号栏。');
    if(existing.length+Math.max(1,markers.length)>claimLimit)throw Error(`每组最多 ${claimLimit} 条权项。`);
    const items=number?[claim(publication,number,text)]:markers.map((m,i)=>
      claim(publication,m[1],text.slice(m.index+m[0].length,markers[i+1]?.index)));
    const result=existing.concat(items);
    if(new Set(result.map(c=>c.id+':'+c.number)).size!==result.length)throw Error('同一公开号下有重复编号，本批未加入。');
    return result;
  }
  function dependencies(claims){
    const lookup=new Map(claims.map((c,i)=>[c.id+':'+c.number,i]));
    return claims.map((item,i)=>{
      const path=[i];let c=item;
      const stop=(status,label)=>({status,label,path:[i]});
      // Only an unambiguous, strictly descending path within this publication can inherit hits.
      while(true){
        const refs=[...c.text.matchAll(/(?:权利要求|\bclaims?\b)\s*(?:第\s*)?(\d*)/gi)];
        if(!refs.length)break;
        const m=refs[0],tail=c.text.slice(m.index+m[0].length).trimStart();
        if(refs.length!==1||!m[1]||/^(?:项\s*)?(?:[,，;；]\s*)?(?:[-~～‐‑–—至到、或和及与/]|\d|(?:and|or|to|through)\b)/i.test(tail))
          return stop('ambiguous','多项或不明引用 · 仅查本条');
        const n=+m[1];
        if(!n||n>=c.number)return stop('invalid','编号关系异常 · 仅查本条');
        const parent=lookup.get(c.id+':'+n);
        if(parent===undefined)return stop('missing',`缺少同文献第 ${n} 项 · 仅查本条`);
        path.push(parent);c=claims[parent];
      }
      return path.length===1?stop('root','未识别引用 · 可能独立'):
        {path,status:'linked',label:'单一引用链 · '+path.map(j=>'P'+(j+1)).join(' → ')};
    });
  }
  function expression(word){
    const body=word.split(/[\s‐‑–—-]+/).map(w=>w.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')).join('[\\s‐‑–—-]+');
    return new RegExp((/^[a-z0-9]/i.test(word)?'\\b':'')+body+(/[a-z0-9]$/i.test(word)?'\\b':''),'i');
  }
  function compare(papers,groups,claims){
    const patterns=groups.map(group=>group.map(expression));
    const docs=papers.map((p,i)=>({id:String(i+1),name:p.title,parts:passages(p,i)}));
    const links=dependencies(claims);
    claims.forEach((c,i)=>{
      const id='P'+(i+1),name=`${c.id} · 权利要求 ${c.number}`;
      docs.push({id,name,parts:links[i].path.map(j=>({label:`${j===i?'本项':'引用项'} · 第 ${claims[j].number} 项 · 未验真`,
        text:claims[j].text,weight:4,ref:'P'+(j+1)}))});
    });
    const rows=docs.map(({id,name,parts})=>{
      parts.sort((a,b)=>b.weight-a.weight);
      const hits=patterns.map(group=>{
        for(const part of parts)for(const pattern of group){
          const m=pattern.exec(part.text);
          if(m)return witness(part,part.text,m.index,m[0].length);
        }
        return null;
      });
      const inherited=id.startsWith('P')&&hits.some(h=>h&&h.ref!==id);
      return {id,name,available:parts.length>0,hits,count:hits.filter(Boolean).length,inherited};
    });
    const missing=groups.filter((_,j)=>!rows.some(r=>r.hits[j]));
    const state=!rows.some(r=>r.available)?'unavailable':missing.length?'incomplete':
      rows.some(r=>r.count===groups.length&&!r.inherited)?'together':
      rows.some(r=>r.count===groups.length)?'chain':'distributed';
    const closest=rows.filter(r=>r.count).sort((a,b)=>b.count-a.count||Number(a.inherited)-Number(b.inherited))[0];
    let next='先补充正文或权利要求，再核对技术动作。';
    if(state==='chain'){
      next=`[${closest.id}] 含上位项命中。按原编号复核引用关系和限制条件，不等于本条文字单独披露。`;
    }else if(state==='together'){
      const kind=closest.id.startsWith('P')?'手录权项及其引用关系':'原文中的条件、顺序和效果';
      next=`先核对 [${closest.id}] 的${kind}。若技术动作相同，缩小或撤回主张。`;
    }else if(state==='distributed'){
      const gaps=groups.flatMap((group,j)=>closest.hits[j]?[]:[`「${group[0]}」见 [${rows.find(r=>r.hits[j]).id}]`]);
      next=`[${closest.id}] 命中 ${closest.count} 项，未匹配的${gaps.join('，')}。先核对组合条件，再固定预算逐项移除，检验新增动作是否有效。`;
    }else if(state==='incomplete'){
      next=(closest?`[${closest.id}] 命中 ${closest.count} 项。`:'')+'待补查：'+missing.map(g=>g[0]).join('、')+'。先换同义词并核对附录，不能据此认定空白。';
    }
    if(closest?.hits.some(h=>h?.caution))next+=' 存在否定或反例线索，请复核语境。';
    return {rows,state,next};
  }
  const trialFields={hypothesis:'待验证假设',baseline:'对照组',controls:'固定条件',metric:'主指标',reject:'否证条件'};
  function trial(papers,groups,result){
    const gap=title=>({kind:'gap',title,sources:[]});
    const full=result.rows.find(r=>r.count===groups.length&&r.id.startsWith('P'));
    if(result.state==='together'||result.state==='chain'){
      const match=full||result.rows.find(r=>r.count===groups.length);
      return {kind:'review',match:match.id,title:`先复核 [${match.id}] · 暂停组合建议`,sources:[],
        reject:'若相同对象在相同条件下按相同顺序执行这些动作，撤回该组合的新颖性主张。仅命中词语不足以撤回。'};
    }
    if(result.state!=='distributed')return gap('缺少特征原文，暂不提出实验候选');
    const fields=matrix(papers),rows=result.rows.filter(r=>!r.id.startsWith('P')&&r.count);
    const best=rows.slice().sort((a,b)=>b.count-a.count)[0];
    if(!best||rows.length<2)return gap('缺少两份带技术特征的论文或实验记录');
    // Recommend only a pair with no joint witness, not a new claim for the entire feature list.
    for(const [a,left] of best.hits.entries()){
      if(!left||left.caution)continue;
      for(const [b] of groups.entries()){
        if(best.hits[b]||result.rows.some(r=>r.hits[a]&&r.hits[b]))continue;
        const donor=rows.find(r=>r.hits[b]&&!r.hits[b].caution);
        if(!donor)continue;
        const pair=[fields[+best.id-1],fields[+donor.id-1]];
        const evidence=pair.map(x=>x[3]).find(h=>h&&!h.caution);
        const measure=evidence?.quote.match(dimensions[3][1])?.[0];
        if(!measure||measure==='降幅')continue;
        const down=/RMSE|MAE|MSE|perplexity|error|loss|损失|误差|耗时|延迟/i.test(measure);
        const x=groups[a][0],y=groups[b][0];
        return {kind:'combine',title:'候选实验 · 跨资料消融',sources:[left,donor.hits[b],evidence],
          warning:pair.map(x=>x[5]).find(Boolean),
          hypothesis:`在「${x}」基础上加入「${y}」，能否${down?'降低':'提高'} ${measure}？`,
          baseline:`同一实现分别测试不加两项、只加「${x}」、只加「${y}」和两项同时加入。`,
          controls:'先核对输入、任务和指标口径能否对齐。固定数据划分、随机种子、训练与调参预算，分种子做配对比较。',
          metric:`${measure}（建议${down?'越低':'越高'}越好，先确认定义）。不直接相减原文中的跨数据集结果。`,
          reject:`若组合的平均 ${measure} ${down?'不低于':'不高于'}最强单项，则撤回组合增益假设。若动作互斥或任务不兼容，停止组合。`};
      }
    }
    return gap('缺少互补动作或可比较指标，先复核否定语境与实验原文');
  }
  function markdown(papers,md){
    const s=session(papers),out=['','## 六维对读 · 本机线索','','按词句定位，每项至多一段；未定位不等于原文未披露。页索引不是模型引用。'];
    const hitText=h=>`[${h.ref}] ${md(h.label)}${h.caution?'（核对否定或反例）':''}：${md(h.quote)}`;
    matrix(papers).forEach((row,i)=>{
      out.push('',`### [${i+1}] ${md(papers[i].title)}`,'');
      if(!papers[i].parts?.length&&!papers[i].textPages?.length)out.push('仅题录，未参与比对。');
      else row.forEach((hit,j)=>out.push(`- ${labels[j]}：${hit?hitText(hit):'未定位'}`));
    });
    if(s.claims.length)out.push('','## 手录权项 · 未验真');
    const links=dependencies(s.claims);
    s.claims.forEach((c,i)=>out.push('',`[P${i+1}] ${c.id} · 权利要求 ${c.number} · ${links[i].label}`,'',`> ${md(c.text)}`));
    if(s.groups.length){
      const result=compare(papers,s.groups,s.claims);
      out.push('','## 技术特征反查 · 本机文字匹配','',states[result.state]+'。不代表技术等同、全球首创或可授权。','',md(result.next));
      const plan=trial(papers,s.groups,result);
      out.push('','### '+md(plan.title),'','本机规则建议，非已完成实验。');
      for(const [key,label] of Object.entries(trialFields))if(plan[key])out.push(`- ${label}：${md(plan[key])}`);
      plan.sources.forEach(h=>out.push('- 依据：'+hitText(h)));
      if(plan.warning)out.push('- 反例或局限：'+hitText(plan.warning));
      result.rows.forEach(row=>{
        out.push('',`### [${row.id}] ${md(row.name)} · ${row.available?row.count+'/'+s.groups.length:'仅题录'}`,'');
        if(row.available)row.hits.forEach((h,j)=>out.push(`- ${md(s.groups[j].join(' / '))}：${h?hitText(h):'未命中'}`));
      });
      out.push('','人工判断：'+verdicts[s.verdict]+(s.source?` [${s.source}] `+md(s.reason):''));
    }
    return out;
  }
  return {labels,verdicts,states,session,inherit,clearVerdict,matrix,parse,claim,claimLimit,importClaims,dependencies,compare,trial,trialFields,markdown,expression,dimensions};
})();

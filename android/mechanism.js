// Local-only V10.2 mechanism comparison for the Android reader.
(function(){
  const actions=[
    ['分块压缩',/分块压缩|按块压缩|分块式压缩|逐块压缩|block[- ]wise compress(?:ion|ing|es|ed)?|compress\w*.{0,48}(?:block by block|in blocks|blockwise)/i],
    ['大小筛选',/大小筛选|按大小筛选|根据文件大小筛选|size[- ](?:based[- ])?(?:screening|filtering)/i],
    ['正交化',/正交化|orthogonali[sz](?:ation|e[ds]?|ing)|onto the orthogonal group/i],
    ['Newton–Schulz 迭代',/牛顿[·－–—-]?舒尔[茨兹]|newton[ ‐‑–—-]+schulz/i]
  ];
  const objects=[
    ['更新矩阵',/更新矩阵|update matri(?:x|ces)/i],['权重矩阵',/权重矩阵|weight matri(?:x|ces)/i],
    ['梯度矩阵',/梯度矩阵|gradient matri(?:x|ces)/i],['矩阵',/矩阵|matri(?:x|ces)/i],
    ['梯度',/梯度|gradients?/i],['权重',/权重|weights?/i]
  ];
  const triggers=[
    ['大小超过阈值',/大小(?:超过|高于|大于)(?:阈值|门限)|size (?:exceeds|is (?:above|greater than)) (?:the |a )?threshold/i],
    ['大小低于阈值',/大小(?:低于|小于)(?:阈值|门限)|size (?:falls below|is (?:below|less than)) (?:the |a )?threshold/i],
    ['每步执行',/每(?:一)?步|each (?:training )?step|every (?:training )?step/i]
  ];
  const cautionPattern=/\b(?:not|without|never|neither|unlike|excluding|avoid\w*|fail\w*|lack\w*|rather than)\b|不(?:采用|使用|含|包含|支持|需要)|未(?:采用|使用|包含|通过|引入)|无需|排除|失败|反例|比较|对比|基线|例如|比如|可能|计划|是否|prior work|previous work|related work|references?/i;
  const normal=value=>String(value??'').replace(/([a-z])-\s+(?=[a-z])/gi,'$1').trim();
  const unique=(text,table)=>{
    let found='',remaining=text;
    for(const [name,pattern] of table){
      if(!pattern.test(remaining))continue;
      if(found)return null;
      found=name;
      remaining=remaining.replace(new RegExp(pattern.source,'gi'),' ');
    }
    return found;
  };
  const split=text=>normal(text).split(/(?<=[。！？!?；;\r\n])|(?<=\.)(?=\s+[^0-9\s])/)
    .map(value=>value.trim()).filter(Boolean);
  function sequence(text,actionMatch){
    const normalized=/归一化|normaliz(?:e|ed|ation|ing)/i.exec(text);
    if(!normalized||!actionMatch)return '';
    const between=text.slice(actionMatch.index+actionMatch[0].length,normalized.index);
    if(/然后|之后|再|随后|then|followed by|after/i.test(between))return '动作 → 归一化';
    const before=text.slice(normalized.index+normalized[0].length,actionMatch.index);
    if(/然后|之后|再|随后|then|followed by|before/i.test(before))return '归一化 → 动作';
    return '';
  }
  function extract(text,ref){
    const features=[],cautions=[];
    split(text).forEach((quote,index)=>{
      const action=actions.find(([,pattern])=>pattern.test(quote));
      if(!action)return;
      const object=unique(quote,objects),trigger=unique(quote,triggers);
      const reason=cautionPattern.test(quote)?'语境待核':(!object||!trigger?'对象或条件待核':'');
      const match=action[1].exec(quote);
      const feature={ref,label:`原文第 ${index+1} 句`,quote,action:action[0],
        object:reason?'':object,trigger:reason?'':trigger,order:reason?'':sequence(quote,match),reason};
      if(reason)cautions.push(feature);else features.push(feature);
    });
    return {features,cautions};
  }
  const changed=(left,right)=>['object','trigger','order'].filter(key=>left[key]&&right[key]&&left[key]!==right[key]);
  function analyze(leftText,rightText){
    const left=extract(leftText,'P01'),right=extract(rightText,'P02'),pairs=[];
    for(const a of left.features){
      const b=right.features.find(item=>item.action===a.action);
      if(!b)continue;
      const changes=changed(a,b),kind=changes.length?'different':'similar';
      pairs.push({id:`${a.action}:${a.label}:${b.label}`,action:a.action,left:a,right:b,kind,changes,
        difference:changes.length?changes.map(key=>`${({object:'对象',trigger:'触发条件',order:'执行顺序'})[key]}：${a[key]} / ${b[key]}`).join('；'):'已提取要素相符，公式和参数仍待核。',
        experiment:changes.length?`固定输入、预算和随机种子，仅切换${changes.map(key=>({object:'对象',trigger:'触发条件',order:'执行顺序'})[key]).join('、')}，记录逐步输出和耗时。`:'固定输入和预算，分别替换两种实现，记录逐步输出、误差和耗时。'});
    }
    const message=!left.features.length&&!right.features.length?'尚未定位可比对的肯定动作':!pairs.length?'两边没有同一技术动作的肯定配对':`${pairs.length} 组候选，仍需人工核对原文语境`;
    return {left,right,pairs,cautions:[...left.cautions,...right.cautions],message};
  }
  const labels={pending:'待复核',comparable:'可比对',different:'有区别'};
  const dimensionLabels={object:'对象',trigger:'触发条件',order:'执行顺序'};
  const quote=(item)=>`- ${item.ref} · ${item.label}：${item.quote}`;
  function markdown(result,votes){
    const out=['# 安卓机制对照 · 规则候选','',
      '本机规则只对同一段落或同一条权项中的技术动作作候选对照；人工标记不证明技术等同、全球首创或可授权。','',result.message];
    result.pairs.forEach(pair=>{
      out.push('',`## ${pair.action} · ${labels[votes[pair.id]||'pending']}`,'',
        `- 差异：${pair.difference}`,
        `- ${quote(pair.left)}`,
        `- ${quote(pair.right)}`,
        `- 判别实验（未执行）：${pair.experiment}`);
      for(const key of Object.keys(dimensionLabels))out.push(`  - ${dimensionLabels[key]}：${pair.left[key]||'未定位'} / ${pair.right[key]||'未定位'}`);
    });
    if(result.cautions.length){
      out.push('','## 语境待核 · 不参与肯定配对');
      result.cautions.forEach(item=>out.push(quote(item)+' · '+item.reason));
    }
    if(!result.pairs.length&&!result.cautions.length)out.push('','未定位动作，不代表没有先例。');
    return out.join('\n');
  }
  const copy=text=>Cases.copy('机制对照 · Markdown',text);
  function render(result,votes){
    const dim=pair=>Object.keys(dimensionLabels).map(key=>`<div class="android-mechanism-dimension"><b>${dimensionLabels[key]}</b><span>${esc(pair.left[key]||'未定位')}</span><span>${esc(pair.right[key]||'未定位')}</span></div>`).join('');
    const pairs=result.pairs.map(pair=>`<section class="android-mechanism-pair"><div class="android-mechanism-head"><h3>${esc(pair.action)} · ${esc(pair.kind==='different'?'条件或步骤有别':'做法可能相近')}</h3><span>${esc(labels[votes[pair.id]||'pending'])}</span></div>
      <div class="android-mechanism-dimension android-mechanism-labels"><b>要素</b><b>${esc(pair.left.ref)}</b><b>${esc(pair.right.ref)}</b></div>${dim(pair)}
      <details><summary>查看两边原句</summary><p>${esc(pair.left.label)}：${esc(pair.left.quote)}</p><p>${esc(pair.right.label)}：${esc(pair.right.quote)}</p></details>
      <p class="android-mechanism-difference">${esc(pair.difference)}</p><p class="android-mechanism-trial"><b>判别实验（未执行）</b> ${esc(pair.experiment)}</p>
      <div class="android-mechanism-votes" role="group" aria-label="人工复核">${Object.entries(labels).map(([key,label])=>`<button data-android-vote="${key}" aria-pressed="${votes[pair.id]===key}">${ico(key==='pending'?'RotateCcw':key==='comparable'?'Check':'X')}${label}</button>`).join('')}</div></section>`).join('');
    const cautions=result.cautions.length?`<details class="android-mechanism-cautions" open><summary>语境待核 · ${result.cautions.length}</summary>${result.cautions.map(item=>`<p>${esc(item.ref)} · ${esc(item.label)}：${esc(item.quote)} · ${esc(item.reason)}</p>`).join('')}</details>`:'';
    return `<p id="androidMechanismStatus" class="tiny">${esc(result.message)}</p>${pairs||'<p class="local-warn">未形成肯定配对，不能把缺失当作区别。</p>'}${cautions}`;
  }
  function open(){
    const votes={};let result=analyze('','');
    dialog('V10.2 · 机制对照',`<section id="androidMechanism"><p class="tiny">仅在本机处理已取得的两段原文，不联网、不替代逐句核验。</p>
      <label class="android-mechanism-field">材料 P01 · 研究起点<textarea id="androidMechanismLeft" rows="5" maxlength="6000" placeholder="粘贴论文正文或权利要求摘录"></textarea></label>
      <label class="android-mechanism-field">材料 P02 · 外部材料<textarea id="androidMechanismRight" rows="5" maxlength="6000" placeholder="粘贴另一份正文或权利要求摘录"></textarea></label>
      <div class="android-mechanism-actions"><button class="primary" id="androidMechanismRun">${ico('GitCompare')}开始对照</button><button class="link" id="androidMechanismExport">${ico('ScrollText')}导出 Markdown</button></div>
      <div id="androidMechanismResult"></div></section>`);
    const rerender=()=>$('#androidMechanismResult').innerHTML=render(result,votes);
    $('#androidMechanismRun').onclick=()=>{result=analyze($('#androidMechanismLeft').value,$('#androidMechanismRight').value);Object.keys(votes).forEach(key=>delete votes[key]);rerender();};
    $('#androidMechanismExport').onclick=()=>copy(markdown(result,votes));
    $('#androidMechanismResult').addEventListener('click',event=>{const button=event.target.closest('[data-android-vote]');if(!button)return;const pair=button.closest('.android-mechanism-pair');const index=[...document.querySelectorAll('.android-mechanism-pair')].indexOf(pair);const key=result.pairs[index]?.id;if(!key)return;votes[key]=button.dataset.androidVote;rerender();});
    rerender();
  }
  window.BeyondMuonAndroidMechanism={analyze,markdown,open};
})();

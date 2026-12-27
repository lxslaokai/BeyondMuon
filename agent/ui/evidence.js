'use strict';
// Both clients display citations by resolving IDs against their own source snapshot.
const Evidence=(()=>{
  const labels={comparison:'方法与结果',limitations:'局限与证据缺口',hypothesis:'待验证假设',test:'对照实验与否证条件'};
  const relations={same:'动作相同',partial:'部分重合',conditional:'条件不同',insufficient:'证据不足'};
  const refs=papers=>papers.flatMap((p,i)=>(p.parts||[]).map((part,j)=>({...part,id:`${i+1}.${j+1}`})));
  const level=p=>p.kind==='pdf'?'PDF 摘录':p.kind==='manual'?'手动摘录':p.kind==='course'?'课程记录':p.pmcid?'开放正文':p.parts?.length?'摘要':'仅题录';
  const doiUrl=p=>'https://doi.org/'+p.doi.split('/').map(encodeURIComponent).join('/');
  function valid(papers,report){
    const ids=new Map(refs(papers).map(x=>[x.id,x.text]));
    const point=r=>typeof r?.text==='string'&&r.text.trim()&&r.text.length<=650&&Array.isArray(r.refs)&&
      r.refs.length>0&&r.refs.length<=4&&new Set(r.refs).size===r.refs.length&&r.refs.every(id=>ids.has(id));
    const pairs=report.contrasts===undefined?[]:report.contrasts;
    const validPair=r=>point(r)&&typeof r.relation==='string'&&Object.hasOwn(relations,r.relation)&&
      r.refs.length===2&&r.refs[0].split('.')[0]!==r.refs[1].split('.')[0]&&Array.isArray(r.quotes)&&r.quotes.length===2&&
      r.quotes.every((q,i)=>typeof q==='string'&&q.trim().length>=8&&q.length<=160&&ids.get(r.refs[i]).includes(q));
    return Array.isArray(pairs)&&pairs.length<=3&&pairs.every(validPair)&&
      Object.keys(labels).every(k=>point(report[k]))&&Array.isArray(report.turns)&&report.turns.length<=6&&
      report.turns.every(t=>point(t)&&typeof t.question==='string'&&t.question.length<=300)&&
      new Set(report.comparison.refs.map(r=>r.split('.')[0])).size>=Math.min(2,papers.filter(p=>p.parts?.length).length);
  }
  function fragments(p,i,expanded=false){
    if(!p.parts?.length)return '';
    return `<details class="ev-parts" ${expanded?'open':''}><summary>${ico('ChevronDown')}${level(p)} · ${p.parts.length} 段</summary>
      ${p.parts.map((x,j)=>`<div class="ev-piece" id="part${i+1}-${j+1}" tabindex="-1"><b>[${i+1}.${j+1}] ${esc(x.label)}</b><p>${esc(x.text)}</p></div>`).join('')}</details>`;
  }
  function focus(ref,quote){
    if(!/^\d+\.\d+$/.test(ref))return;
    const el=$('#part'+ref.replace('.','-'));if(!el)return;
    document.querySelectorAll('.ev-piece.is-focused').forEach(n=>{
      n.classList.remove('is-focused');const p=n.querySelector('p');p.textContent=p.textContent;
    });
    const p=el.querySelector('p'),text=p.textContent,at=quote?text.indexOf(quote):-1;
    if(at>=0){
      const mark=document.createElement('mark');mark.textContent=quote;
      p.replaceChildren(text.slice(0,at),mark,text.slice(at+quote.length));
    }
    el.closest('details').open=true;el.classList.add('is-focused');el.focus({preventScroll:true});el.scrollIntoView({block:'center'});
  }
  function semanticHTML(pairs){
    if(!pairs?.length)return '<p class="ev-caption">语义对照 · 暂无可逐字核验的成对引文</p>';
    return `<section class="ev-pairs"><h3>${ico('Layers3')}语义对照</h3>${pairs.map(row=>`
      <article><b>${relations[row.relation]}</b><p>${esc(row.text)}</p>
      ${row.refs.map((r,i)=>`<button class="link ev-literal" data-cite="${esc(r)}" data-quote="${esc(row.quotes[i])}">
        <strong>[${esc(r)}]</strong><span>${esc(row.quotes[i])}</span></button>`).join('')}</article>`).join('')}
      <p class="ev-caption">引文已逐字匹配 · 技术判断由 AI 提出，待复核</p></section>`;
  }
  function reportHTML(data,active){
    const item=(title,row)=>`<div class="ev-point"><h3>${esc(title)}</h3><p>${esc(row.text)}</p>
      <div class="ev-cites">${row.refs.map(r=>`<button class="link" data-cite="${esc(r)}" title="核对来源 ${esc(r)}">${ico('BookOpen')}[${esc(r)}]</button>`).join('')}</div></div>`;
    return `<div class="ev-analysis"><p class="ev-caption">AI 分析 · 已核对片段编号，结论仍需复核</p>
      ${semanticHTML(data.contrasts)}
      ${Object.entries(labels).map(([k,title])=>item(title,data[k])).join('')}
      ${data.turns.map((t,i)=>item(`追问 ${i+1} · ${t.question}`,t)).join('')}
      ${!active?'':data.turns.length>=6?'<p class="ev-caption">本报告已完成 6 次追问</p>':`<div class="ev-ask"><textarea rows="2" maxlength="300" id="followQuestion" aria-label="追问" placeholder="例如：两种方法的实验预算可以直接比较吗？"></textarea>
      <button id="askRun" class="primary">${ico('ArrowRight')}追问</button></div>`}</div>`;
  }
  // Keep imported text inert in Markdown viewers; never treat article content as markup.
  const md=s=>String(s).replace(/\s+/g,' ').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/([\\`*_\[\]#!|~])/g,'\\$1');
  function markdown(query,papers,report){
    const lines=['# '+md(query),'','BeyondMuon V9.3 · 片段研读，未通读全文。AI 推断与实验假设需独立复核。'];
    const point=(title,r)=>lines.push('','## '+md(title),'',md(r.text)+' '+r.refs.map(id=>`[${id}]`).join(' '));
    if(report?.comparison){
      lines.push('','## 语义对照 · AI 推断','',report.contrasts?.length?'仅核对引文与片段逐字匹配，不证明技术等同。':'暂无可逐字核验的成对引文。');
      for(const pair of report.contrasts||[]){
        lines.push('',`### ${relations[pair.relation]}`,'',md(pair.text),'');
        pair.refs.forEach((r,i)=>lines.push(`- [${r}] ${md(pair.quotes[i])}`));
      }
      for(const [k,title] of Object.entries(labels))point(title,report[k]);
      report.turns.forEach((t,i)=>point(`追问 ${i+1} · ${t.question}`,t));
    }
    if(typeof Lens!=='undefined')lines.push(...Lens.markdown(papers,md));
    lines.push('','## 证据与来源');
    papers.forEach((p,i)=>{
      lines.push('',`### [${i+1}] ${md(p.title)}`,[level(p),p.venue,p.year].filter(Boolean).map(md).join(' · '));
      if(p.doi)lines.push(doiUrl(p));
      else if(/^https:\/\/(arxiv\.org|openalex\.org|www\.semanticscholar\.org|europepmc\.org)\//.test(p.url||''))lines.push(md(p.url));
      if(p.pmcid)lines.push('https://europepmc.org/articles/'+p.pmcid);
      (p.parts||[]).forEach((x,j)=>lines.push('',`[${i+1}.${j+1}] ${md(x.label)}`,'',`> ${md(x.text)}`));
    });
    return lines.join('\n');
  }
  return {refs,level,doiUrl,valid,fragments,focus,reportHTML,markdown,md};
})();

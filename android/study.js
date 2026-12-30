// Both kinds of study share the original 30-record store; a local query never sends data.
function createLocalStudy({view,sample,lab,row,navigate,deviceCheck}){
  const key='beyondmuon.research.v1',limit=30;
  const normal=s=>s.normalize('NFKC').toLowerCase().trim().replace(/\s+/g,' ');
  const aliases={矩阵逆平方根:'inverse square root',逆平方根:'inverse square root',矩阵开方:'matrix square root',
    矩阵:'matrix',残差:'residual',迭代:'iteration',优化器:'optim',协方差:'covariance',正交:'orthogonal',
    动量:'momentum',牛顿舒尔茨:'newton schulz',预条件:'precondit',谱:'spectral'};
  const examples=['矩阵逆平方根','Muon Newton-Schulz','减少迭代次数'];
  let records=[],blocked=false,current=null,draft='',note='',message='',dirty=false;
  function read(){
    try{
      const data=JSON.parse(localStorage.getItem(key)??'[]');
      if(!Array.isArray(data)||data.length>limit||!data.every(r=>r&&typeof r.query==='string'&&
        r.query.trim()&&r.query.length<=160&&typeof r.note==='string'&&r.note.length<=2000&&Number.isFinite(r.time)&&
        (r.online===undefined||validOnline(r.online))))throw Error();
      records=data;
    }catch{blocked=true;}
  }
  read();
  function write(rows){
    if(blocked)return false;
    try{localStorage.setItem(key,JSON.stringify(rows));records=rows;return true;}
    catch{return false;}
  }
  function update(query,text,online){
    const other=records.filter(r=>!!r.online!==!!online||normal(r.query)!==normal(query));
    current={query,note:text,time:Date.now(),...(online?{online}:{})};
    const saved=write([current,...other].slice(0,limit));
    message=saved?'已保存到本机':blocked?'未保存 · 历史不可读，原数据未更改':'未保存 · 本机存储不可用';
    if(saved)dirty=false;
    return saved;
  }
  function search(query){
    const plain=s=>normal(s).replace(/[-–—]+/g,' ');
    const terms=Array.from(new Set(plain(query).split(/[\s,，。?？、;；]+/).filter(Boolean)));
    const groups=terms.map(t=>[t,...Object.entries(aliases).filter(([word])=>t.includes(word)&&
      (!aliases[t]||word===t)).map(([,en])=>en)]);
    function rank(list,field){
      return list.map(item=>{
        const text=plain(field(item));
        const hits=groups.map(g=>g.find(term=>text.includes(term))).filter(Boolean);
        return {item,hits};
      }).filter(r=>r.hits.length).sort((a,b)=>b.hits.length-a.hits.length);
    }
    const papers=rank(sample.papers,p=>p.title+' '+p.year);
    const comparisons=rank(sample.comparisons,c=>[c.claim,c.known,c.difference,c.next].join(' '));
    return {papers,comparisons};
  }
  function copyDialog(title,text){
    dialog(title,`<textarea readonly id="localCopy" aria-label="${esc(title)}" rows="${text.length>180?10:4}"></textarea>
      <div class="local-actions"><button class="primary" id="copyText">${ico('FileText')}复制</button></div>`);
    const box=$('#localCopy'),button=$('#copyText');box.value=text;
    button.onclick=async()=>{
      box.focus();box.select();
      try{await navigator.clipboard.writeText(text);button.textContent='已复制';}
      catch{button.textContent='已选中，可长按复制';}
    };
  }
  document.addEventListener('click',event=>{
    const link=event.target.closest('a[href]');
    if(!link)return;
    event.preventDefault();
    if(/^https?:$/.test(link.protocol))copyDialog('来源地址',link.href);
  },true);
  function report({papers,comparisons}){
    const lines=['# '+current.query,'','本机规则检索 · 仅课程题录及技术对照，未查询全文或联网查新。',
      '','## 我的笔记',note||'（无）','','## 题录线索（'+papers.length+'）'];
    for(const {item:p,hits} of papers)lines.push(`- ${p.title} (${p.year}) · ${hits.join('、')}`,`  ${p.url}`);
    lines.push('','## 技术对照（'+comparisons.length+'）');
    for(const {item:c} of comparisons)lines.push(`- ${c.claim}：${c.status}`,c.known,c.difference,'下一步：'+c.next,...c.sources.map(s=>s.url));
    if(!papers.length&&!comparisons.length)lines.push('本地未命中，不代表没有先例。');
    copyDialog('研究记录 · Markdown',lines.join('\n'));
  }
  Cases.copy=copyDialog;
  function historyRows(all){
    if(blocked)return '<p class="local-blank local-warn">历史不可读，已暂停写入。</p>';
    if(!records.length)return '<p class="local-blank tiny">暂无研究记录</p>';
    return records.slice(0,all?limit:2).map((r,i)=>`<div class="local-recent">
      <button class="m-row" data-open-record="${i}">${ico('FileText')}<span><b>${esc(r.query)}</b>
      <small>${r.online?(r.online.report?'AI 报告':'题录')+' · ':''}${esc(stamp(r.time))}${r.note?' · 有笔记':''}</small></span>${ico('ChevronRight')}</button>
      ${all?`<button class="local-remove" data-remove-record="${i}" aria-label="删除第 ${i+1} 条" title="删除记录">${ico('X')}</button>`:''}</div>`).join('');
  }
  function home(){
    view.innerHTML=`<div class="m-title local-title"><h1>研究工作台</h1>
      <button id="localNew" class="primary">${ico('NotebookPen')}新建研究</button></div>
      <button id="onlineNew" class="net-entry">${ico('Globe2')}<span><b>深度阅读</b><small>联网查文献 · PDF 摘录 · 对比与追问</small></span>${ico('ArrowRight')}</button>
      <div class="local-counts"><button data-action="library"><b>${sample.papers.length}</b>课程题录 ${ico('ChevronRight')}</button>
      <button data-action="ideas"><b>${sample.comparisons.length}</b>技术对照 ${ico('ChevronRight')}</button></div>
      <div class="m-head local-topline"><h2>最近研究</h2><button class="link" data-action="account">全部记录 ${ico('ChevronRight')}</button></div>
      ${historyRows(false)}
      <section class="local-stats"><div class="m-head"><h2>示例数据对照</h2><button class="link" data-action="lab">实验室 ${ico('ChevronRight')}</button></div>
      <p class="tiny">公开演示数据 · 仅用于检查移动端界面</p>
      <div class="m-values"><div><b>${(lab.primary.candidate.gain*100).toFixed(2)}%</b>演示差值</div><div><b>${lab.better}<small> / ${lab.total}</small></b>示例通过项</div></div>
      <p class="tiny">该页面不代表真实实验结论</p></section>
      ${row('replay','Layers3','公开演示回放','固定示例')}`;
  }
  function account(){
    view.innerHTML=`<div class="m-title local-title"><h1>我的研究</h1><button class="link local-danger" id="clearRecords" ${records.length||blocked?'':'disabled'}>清空记录</button></div>
      <p class="tiny">本机保存 ${records.length} / ${limit} 条 · 超出后移除最早记录</p>
      <button id="caseLibrary" class="link">${ico('LibraryBig')}创新档案</button>
      ${historyRows(true)}${net.settings()}${deviceCheck()}<p class="tiny m-sub">BeyondMuon V10.2 · 卸载后本机记录将丢失</p>`;
    $('#checkService').textContent='本机优先 · 按次联网';
  }
  let onlineMode=false;
  const net=createOnlineStudy({view,copyDialog,
    hasReport:q=>records.some(r=>r.online?.report&&normal(r.query)===normal(q)),
    open:()=>current?.online?current:null,
    detach(){current=null;},
    save(query,data){
      const prev=records.find(r=>r.online&&normal(r.query)===normal(query));
      return update(query,prev?.note||'',data);
    },
    local(){select(null);study();}
  });
  function study(){
    if(onlineMode){net.show();return;}
    $('#connection').textContent='本机离线';
    view.innerHTML=`<div class="m-title local-title"><h1>本地研究</h1><button class="link" data-action="account">${ico('History')}历史</button></div>
      ${net.tabs(false)}
      <form class="local-search" id="localForm"><div class="field">${ico('Search')}<input id="localQuery" autocomplete="off" maxlength="160" aria-label="课题关键词" placeholder="课题关键词" enterkeyhint="search"></div>
      <button class="primary" id="localRun" type="submit">检索</button></form>
      <p class="local-label">${sample.papers.length} 条课程题录 · ${sample.comparisons.length} 组技术对照 · 本机规则</p>
      <div class="android-local-tools"><button id="androidMechanismOpen" type="button">${ico('GitCompare')}机制对照<span>对象、触发条件、顺序</span></button></div>
      <div id="localStatus" role="status"></div><div id="localResults"></div>`;
    const input=$('#localQuery');input.value=draft;
    input.oninput=()=>{draft=input.value;};
    $('#localForm').onsubmit=e=>{
      e.preventDefault();const q=input.value.trim();
      if(!q){$('#localStatus').textContent='请输入课题关键词';return;}
      guard(()=>{
        draft=q;note=records.find(r=>!r.online&&normal(r.query)===normal(q))?.note||'';
        dirty=false;update(q,note);input.blur();study();window.scrollTo(0,0);
      });
    };
    if(!current){
      $('#localResults').innerHTML=`<div class="local-presets"><h2>研究示例</h2>${examples.map((q,i)=>`<button data-example="${i}">${q}${ico('ArrowRight')}</button>`).join('')}</div>`;
      return;
    }
    const data=search(current.query),{papers,comparisons}=data;
    $('#localStatus').textContent=dirty?'笔记未保存':message;
    $('#localStatus').classList.toggle('warn',dirty||message.startsWith('未保存'));
    $('#localResults').innerHTML=`<div class="m-head"><h2>${esc(current.query)}</h2><button class="link" id="localReport">${ico('ScrollText')}报告</button></div>
      <p class="tiny">${papers.length} 条题录 · ${comparisons.length} 组对照${papers.length||comparisons.length?' · 按命中词数排序':''}</p>
      ${!papers.length&&!comparisons.length?'<p class="local-warn">本地未命中，不代表没有先例。</p>':''}
      <div class="local-notes"><div class="m-head"><label for="localNote">研究笔记</label><button class="link" id="saveNote">${ico('Check')}保存笔记</button></div>
      <textarea rows="2" maxlength="2000" id="localNote" placeholder="待核对的问题或实验想法"></textarea></div>
      ${comparisons.map(({item:c})=>`<section class="local-compare"><b>${esc(c.claim)} · ${esc(c.status)}</b><p>${esc(c.known)}</p><p>${esc(c.difference)}</p><p>下一步：${esc(c.next)}</p>${c.sources.map(s=>external(s.url,s.title)).join(' · ')}</section>`).join('')}
      ${papers.map(({item:p,hits})=>`<article class="item local-paper">${external(p.url,p.title)}<p class="tiny">${esc(p.year)} · ${esc(p.sources.map(s=>sources[s]).join(' / '))} · 命中 ${esc(hits.join('、'))}</p></article>`).join('')}`;
    const field=$('#localNote');field.value=note;
    field.oninput=()=>{note=field.value;dirty=note!==current.note;$('#localStatus').textContent=dirty?'笔记未保存':message;};
    $('#saveNote').onclick=()=>{
      const saved=update(current.query,field.value);
      $('#localStatus').textContent=saved?'笔记已保存到本机':message;
      $('#localStatus').classList.toggle('warn',!saved);
    };
    $('#localReport').onclick=()=>report(data);
  }
  function confirmAction(title,detail,caption,action){
    dialog(title,`<p>${esc(detail)}</p><div class="local-actions"><button id="localCancel">取消</button><button class="outline local-danger" id="localConfirm">${caption}</button></div>`);
    $('#localCancel').onclick=()=>$('#modal').close();
    $('#localConfirm').onclick=()=>{$('#modal').close();action();};
  }
  function guard(action){
    if(dirty)confirmAction('放弃未保存的笔记？','此操作会替换当前研究。','放弃笔记',action);
    else action();
  }
  function select(r){
    onlineMode=!!r?.online;net.reset();
    current=r||null;draft=r?.query||'';note=r?.note||'';dirty=false;
    message=r?'本机记录 · '+stamp(r.time):'';
  }
  function remove(index){
    const all=index===undefined;
    confirmAction(all?'清空全部研究记录？':'删除这条研究？',all?'本机研究和笔记将一并移除，无法撤销。独立的创新档案保留。':records[index].query,'确认删除',()=>{
      try{
        const removed=all||records[index]===current;
        if(all){localStorage.removeItem(key);records=[];blocked=false;}
        else if(!write(records.filter((_,i)=>i!==index)))throw Error();
        if(removed)select(null);
        account();
      }catch{dialog('未删除','本机存储不可用，记录未更改。');}
    });
  }
  view.addEventListener('click',e=>{
    const b=e.target.closest('button');if(!b)return;
    if(b.id==='localNew'||b.hasAttribute('data-open-record'))guard(()=>{
      select(records[b.dataset.openRecord]);navigate('study');
    });
    if(b.id==='onlineNew'||(b.id==='chooseOnline'&&!onlineMode))guard(()=>{
      select(null);onlineMode=true;navigate('study');
    });
    if(b.hasAttribute('data-example')){draft=examples[b.dataset.example];$('#localQuery').value=draft;$('#localQuery').focus();}
    if(b.id==='clearRecords')remove();
    if(b.id==='caseLibrary')Cases.open();
    if(b.id==='androidMechanismOpen')window.BeyondMuonAndroidMechanism.open();
    if(b.hasAttribute('data-remove-record'))remove(Number(b.dataset.removeRecord));
  });
  return {show:route=>({home,account,study})[route]()};
}

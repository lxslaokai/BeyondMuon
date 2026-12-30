// The server resolves trusted identifiers. The browser only schedules confirmed refs.
const key=t=>t&&`${t.kind}:${t.id}`;
const weights={priority:0,possible:1,unknown:2,weak:3};
const accessory=/(?:^|[./_-])(?:fig(?:ure)?|tab(?:le)?|supp(?:lementary)?|dataset|appendix)[. _-]*\d+\b/i;
export const providers={pdf:'arXiv · PDF',excerpt:'Europe PMC · 正文节选',claims:'Semantic Scholar · 索引权项'};
export const outcomes={queued:'等待',reading:'读取中',ok:'可比对',empty:'无正文',unparsed:'权项待分段',failed:'读取失败',stopped:'已停止',skipped:'跳过'};

export function plan(m,{targets,taken,limit,busy}){
  const free=Math.max(0,limit-taken.length),seen=new Set(taken.map(ref=>key(targets[ref])));
  const items=m.sources.map(({r,base,error})=>{
    const {ref,title,relevance,relation}=r.row,t=targets[ref];
    const level=weights[relevance?.level]??2;
    const extra=accessory.test(t?.id)||/^(?:figure|table|supplementary material)\s+\d/i.test(title);
    const order=level*2+Number(relation!=='直接反查')+Number(base||extra)*10+Number(!!error)*20;
    const reason=taken.includes(ref)?'已读入':!t?'无受支持的公开编号':'';
    return {ref,title,base,error,relation,level,extra,order,reason,target:t,label:relevance?.label||'相关性待核'};
  }).sort((a,b)=>a.order-b.order||a.ref.localeCompare(b.ref));
  for(const item of items){
    if(item.reason)continue;
    const id=key(item.target);
    if(seen.has(id))item.reason='编号重复';
    seen.add(id);
  }
  const available=items.filter(i=>!i.reason),retry=available.filter(i=>i.error).slice(0,free).map(i=>i.ref);
  const candidates=available.filter(i=>!i.base&&!i.extra&&!i.error&&i.level<=1);
  const pool=candidates.filter(i=>i.level===candidates[0].level);
  // Balance equally relevant papers and patents, without promoting a weaker match.
  const other=pool.findIndex(i=>i.ref[0]!==pool[0].ref[0]);
  if(other>1)pool.splice(1,0,...pool.splice(other,1));
  const recommended=pool.slice(0,Math.min(3,free)).map(i=>i.ref);
  return {items,free,limit,busy,recommended,retry};
}

export async function run({preview,selected,confirmed,inspect,request,alive,accept,progress=()=>{}}){
  const choices=selected.map(ref=>preview.items.find(i=>!i.reason&&i.ref===ref));
  if(confirmed!==true||preview.busy||!choices.length||choices.length>preview.free||choices.some(i=>!i)||
    new Set(choices.map(i=>key(i.target))).size!==choices.length)throw Error('请重新核对批次和剩余名额。');
  const entries=choices.map(({ref,target})=>({ref,...target,status:'queued'}));
  const finish=(e,status,message='')=>{Object.assign(e,{status,message,at:new Date().toISOString()});progress(entries);};
  let halt='';
  for(const entry of entries){
    const {ref}=entry;
    if(!alive()||halt){finish(entry,'stopped',halt);continue;}
    entry.status='reading';progress(entries);
    let now;
    try{now=await inspect();}
    catch(e){halt=e.message||'无法核对任务状态';finish(entry,'stopped',halt);continue;}
    if(!alive()){finish(entry,'stopped');continue;}
    if(now.busy||now.taken.length>=now.limit){finish(entry,'skipped',now.busy?'任务正在读取其他原文':'任务已满');continue;}
    if(key(now.targets[ref])!==key(entry)){finish(entry,'skipped','编号已变化');continue;}
    if(now.taken.includes(ref)||now.taken.some(id=>key(now.targets[id])===key(entry))){finish(entry,'skipped','已读入相同编号');continue;}
    try{
      const doc=await request(ref);
      if(doc?.ref!==ref||doc.kind!==entry.kind)throw Error('返回的原文编号或类型不一致');
      finish(entry,accept(doc));
    }catch(e){finish(entry,'failed',e.message);}
  }
  return entries;
}

// Exercise authorization, scheduling and evidence boundaries without provider traffic.
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path');
const root=path.join(__dirname,'../agent/ui');
const read=name=>fs.readFileSync(path.join(root,name+'.js'),'utf8');
Object.assign(globalThis,require('node:vm').runInNewContext(read('evidence')+'\n'+read('lens')+'\n;({Lens,Evidence})'));
async function test(){
  assert.ok(fs.existsSync(path.join(root,'batch.mjs')),'missing confirmed batch planner');
  const {plan,run}=await import('../agent/ui/batch.mjs');
  const {review,scope}=await import('../agent/ui/review.mjs');
  const {analyze,cross,report}=await import('../agent/ui/innovation.mjs');
  const groups=[['gated encoder'],['neighbor sampling']];
  const idea={title:'Local | test',hits:['R1','R3'],screen:{failed:['R3']}};
  const row=(ref,level='priority',hits=['R1'])=>({ref,title:'Study '+ref,hits,url:'https://example.invalid/'+ref,relevance:{level}});
  const rows=scope({ideas:[idea,{hits:['R2']}],trace:[{id:'R1'},{id:'R2'},{id:'R3',error:'503'},{id:'R4'}],
    papers:[row('P01'),row('P02'),row('P03'),row('P04','weak'),row('P05'),row('P06'),row('P07'),row('P08','priority',['R2']),
      row('P09','priority',['R3']),row('P10'),row('P11','possible',['R4']),row('P12')],patents:[row('T01'),row('T02')]},idea);
  const pdf=id=>({kind:'pdf',id}),targets={P01:pdf('2401.11111v1'),P02:pdf('2401.12345'),P03:pdf('2401.12345'),P04:pdf('2401.12346'),
    P05:{kind:'excerpt',id:'10.1234/item/table-2'},P06:pdf('2401.12348'),P08:pdf('2401.12349'),P09:pdf('2401.12452'),P10:pdf('2401.12350'),
    P11:pdf('2401.12351'),P12:pdf('2401.12352'),T01:{kind:'claims',id:'US123456A1'},T02:{kind:'claims',id:'US123457A1'}};
  const snapshot={limit:8,taken:['P08','P09','P10','X1','X2'],targets,busy:false};
  const results=rows.map(r=>review(r,null,groups));
  const model=analyze({topic:'Study P01',idea,groups,results,errors:{P06:'503'}});
  const p=plan(model,snapshot);
  assert.equal(p.free,3);assert.equal(p.items.find(i=>i.ref==='P03').reason,'编号重复');
  assert.deepEqual(p.recommended,['P02','T01','P12']);
  assert.deepEqual(plan(model,{...snapshot,taken:['P12','T02','P10']}).recommended,['P02','T01'],
    'do not pad a high-priority selection with merely possible matches');
  assert.deepEqual(p.retry,['P06']);assert.ok(p.items.find(i=>i.ref==='P07').reason);
  assert.ok(!p.items.some(i=>['P08','P09'].includes(i.ref)));
  assert.equal(plan(model,{...snapshot,limit:5}).recommended.length,0);
  assert.ok(!plan(model,{...snapshot,taken:['P03']}).recommended.includes('P02'));
  const sent=[],request=async ref=>{sent.push(ref);if(ref==='T01')throw Error('HTTP 503 <oops>');return {ref,kind:'pdf'};};
  const args={preview:p,selected:p.recommended,inspect:async()=>snapshot,request,alive:()=>true,accept:()=> 'ok'};
  for(const selection of [[],['P02','P02'],['P07'],['P08'],['P02','T01','P12','P04']]){
    await assert.rejects(run({...args,selected:selection,confirmed:true}));
  }
  await assert.rejects(run(args));assert.deepEqual(sent,[]);
  const history=await run({...args,confirmed:true});
  assert.deepEqual(sent,p.recommended);assert.deepEqual(history.map(x=>x.status),['ok','failed','ok']);
  assert.ok(history.every(x=>!x.doc&&!x.row));
  let live=true;
  const stopped=await run({...args,confirmed:true,request:async ref=>{live=false;return {ref,kind:'pdf'};},alive:()=>live});
  assert.deepEqual(stopped.map(x=>x.status),['ok','stopped','stopped']);
  const changed=async changes=>run({...args,confirmed:true,inspect:async()=>({...snapshot,...changes})});
  assert.equal((await changed({busy:true}))[0].status,'skipped');
  assert.equal((await changed({limit:5}))[0].status,'skipped');
  assert.equal((await changed({taken:['P03','P12','T01']}))[0].status,'skipped');
  assert.equal((await changed({targets:{}}))[0].status,'skipped');
  assert.deepEqual(sent,p.recommended);
  console.log('PASS: scoped recommendations, trusted IDs, confirmation, capacity, duplicate cache, stop, partial 503 and live recheck.');

  const paper=(ref,text)=>review(rows.find(r=>r.ref===ref),{ref,kind:'pdf',paper:{pages:1,textPages:[{page:1,text}]}},groups);
  const claims=extra=>review(rows.find(r=>r.ref==='T01'),{ref:'T01',kind:'claims',code:'US123456A1',
    claims:'1. A device with a gated encoder.\n2. '+extra+' using neighbor sampling.'},groups);
  const build=extra=>analyze({topic:'Study P01',idea,groups,history:[history],results:[paper('P01','We use a gated encoder and neighbor sampling.'),
    paper('P02','We use a gated encoder. We compare against neighbor sampling.'),paper('P04','Without a gated encoder. We use neighbor sampling.'),
    claims(extra),paper('P06',''),results.find(r=>r.row.ref==='P07')]});
  const split=build('A separate device'),view=cross(split);
  assert.match(view.summary,/分散/);assert.equal(view.rows.length,4);
  assert.equal(view.rows.find(u=>u.ref==='T01').count,1);
  assert.match(view.summary,/不能/);assert.equal(view.rows.filter(u=>u.isBase).length,1);
  assert.match(cross(build('The device of claim 1,')).summary,/T01/);
  const md=report(split);assert.match(md,/交叉比对/);assert.match(md,/批次记录/);
  assert.match(md,/T01 · 权利要求 2[\s\S]*A separate device using neighbor sampling/,'separate claim needs its own evidence');
  assert.equal(view.additional[0].id,'T01:2');
  assert.match(md,/HTTP 503 &lt;oops&gt;/);assert.doesNotMatch(md,/<oops>/);
  assert.match(md,/比较或举例/);assert.match(md,/疑似否定/);assert.match(md,/偏移/);
  assert.match(cross(model).summary,/没有可比对/);
  console.log('PASS: independent claims remain split, chain witness, seed, comparator and negation, escaped batch history.');
}
test().catch(e=>{console.error(e);process.exitCode=1});

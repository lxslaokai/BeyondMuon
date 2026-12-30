// Real V9.5 extraction results, not fabricated matching scores.
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path');
const root=path.join(__dirname,'../agent/ui');
const read=name=>fs.readFileSync(path.join(root,name+'.js'),'utf8');
Object.assign(globalThis,require('node:vm').runInNewContext(read('evidence')+'\n'+read('lens')+'\n;({Lens,Evidence})'));
async function test(){
  assert.ok(fs.existsSync(path.join(root,'innovation.mjs')),'no source-grounded analysis available');
  const {review}=await import('../agent/ui/review.mjs');
  const {analyze,report}=await import('../agent/ui/innovation.mjs');
  const groups=[['gated encoder','encoding gate'],['neighbor sampling']];
  const idea={title:'Compare <script> | X',test:'Fixed split; hold out test set.',risk:'Budget drift.',hits:['R2','R3'],screen:{failed:['R3']}};
  const topic='A Study: Gated Encoders';
  const source=ref=>({ref,title:'Test '+ref,ids:['R2'],relation:'直接反查',url:'https://example.invalid/'+ref,year:2025});
  const paper=(ref,text,options={},terms=groups)=>review({...source(ref),...options},text===null?null:
    {kind:'pdf',ref,digest:'sha-'+ref,at:'2026-12-18',identity:'known version',url:source(ref).url,
      paper:{pages:8,clipped:true,textPages:[{page:7,text}]}},terms);
  const patent=(ref,claims)=>review(source(ref),{kind:'claims',ref,claims,code:'US123456A1',url:source(ref).url},groups);
  const build=(results,settings={},errors={})=>analyze({topic,idea,groups,results,settings,errors});
  const both='We use a gated encoder for neighbor sampling.';
  const seed=paper('P01',both,{title:'A study – GATED encoders',relation:'主题参照'});
  const unread=paper('P02',null),bad=patent('T01','No numbered claims in source.');
  const no=build([unread,bad,paper('P03','')],{},{P02:'HTTP 503',T11:'outside scope'});
  assert.equal(no.lead,null);assert.equal(no.read.length,0);assert.equal(no.focus,null);
  assert.equal(no.trial,null);assert.match(report(no),/HTTP 503/);assert.doesNotMatch(report(no),/outside scope|US123456A1.*命中全部/);
  const start=build([seed,unread]);
  assert.equal(start.lead,null);assert.equal(start.focus.ref,'P01');assert.equal(start.external.length,0);
  assert.equal(start.gap,null);assert.equal(start.rows[0].hit.positive.page,7);
  const duplicate=paper('P07',both);duplicate.doc.digest=seed.doc.digest;
  assert.equal(build([seed,duplicate]).lead,null,'duplicate PDF is not a new source');
  assert.equal(build([paper('P09',both)],{base:'P09'}).lead,null);
  const identified=analyze({topic:'https://arxiv.org/abs/2401.12345',idea,groups,results:[paper('P20',both,{url:'https://arxiv.org/abs/2401.12345v3'})]});
  assert.equal(identified.lead,null);
  const negative=paper('P04','We do not use a gated encoder or neighbor sampling.');
  const caution=build([negative]);assert.equal(caution.lead,null);assert.equal(caution.cautions.length,1);
  assert.ok(caution.rows[0].hit.negative);assert.match(report(caution),/疑似否定/);
  console.log('PASS: unread, failed and unparsed sources, seed identity, PDF duplicates, negative-only signals.');

  const term1='1. A method comprising a gated encoder.\n';
  const split=patent('T02',term1+'2. A distinct method using neighbor sampling.');
  const ambiguous=patent('T03',term1+'2. The method of claim 1 or 3, using neighbor sampling.');
  const chain=patent('T04',term1+'2. The method of claim 1, using neighbor sampling.');
  const whole=patent('T05','1. A device using an encoding gate and neighbor sampling.');
  assert.equal(analyze({topic:whole.row.title,idea,groups,results:[whole]}).lead?.ref,'T05','short matching patent title is not an identifier');
  assert.equal(analyze({topic:'US123456A1',idea,groups,results:[whole]}).lead,null);
  const isolated=build([split,ambiguous]);
  assert.equal(isolated.lead.count,1);assert.equal(isolated.gap,null,'independent claims of one patent are not two publications');
  assert.equal(isolated.rows.filter(r=>r.hit.positive).length,1);
  assert.ok(isolated.ranked.every(r=>r.count===1));
  const mixed=paper('P05','We use a gated encoder. We also discuss neighbor sampling.');
  const history=JSON.stringify([seed,mixed,chain,whole,split]);
  const ranked=build([seed,mixed,chain,whole,split]);
  assert.equal(ranked.lead.ref,'T05');assert.equal(ranked.gap,null);
  assert.equal(ranked.ranked.filter(r=>r.ref==='T02').length,1);
  assert.equal(ranked.ranked.find(r=>r.ref==='T04').count,2);
  assert.equal(JSON.stringify([seed,mixed,chain,whole,split]),history,'no mutation of source data');
  const one=build([chain]);assert.deepEqual(one.rows.map(x=>x.hit.positive.number),[1,2]);
  assert.match(report(one),/2 → 1/);assert.match(report(one),/权利要求 1/);
  const alternate=build([split],{focus:'T02:2'});
  assert.equal(alternate.rows[0].hit.positive,null);assert.equal(alternate.rows[1].hit.positive.number,2);
  console.log('PASS: one rank per source, single-claim and chain precedence, split and ambiguous isolation, switchable claims.');

  const a=paper('P10','We use an encoding gate.'),b=paper('P11','We use neighbor sampling.');
  const pair=build([a,b],{condition:'noisy <input>',metric:'latency | ms',direction:'lower',threshold:'2.5'});
  assert.deepEqual(pair.gap.features,[0,1]);assert.deepEqual(pair.gap.refs,['P10','P11']);
  assert.equal(pair.lead.count,1);assert.equal(pair.trial.arms.length,4);assert.equal(pair.trial.ablations.length,2);
  assert.match(pair.trial.reject,/2\.5/);assert.match(pair.trial.reject,/降低/);
  assert.equal(build([a,b,paper('P12',both)]).gap,null);
  const more=[...groups,['temperature']];
  const hidden=review(source('T07'),{kind:'claims',ref:'T07',code:'US778899A1',
    claims:'1. A method using a gated encoder and temperature.\n2. A device using a gated encoder and neighbor sampling.'},more);
  const other=paper('P15','We use neighbor sampling with temperature.',{},more);
  assert.equal(analyze({topic,idea,groups:more,results:[hidden,other]}).gap,null,'check non-leading claims before proposing a pair');
  const special=analyze({topic,idea,groups:[['constructor']],results:[paper('P16','A constructor was used.',{},[['constructor']])],settings:{actions:{}}});
  assert.equal(special.rows[0].action,'constructor','never read a draft from the object prototype');
  assert.match(report(build([unread],{condition:'same compute',metric:'runtime ms',threshold:'0.8',direction:'lower'})),/runtime ms/);
  assert.equal(build([a,{...b,doc:{...b.doc,digest:a.doc.digest}}]).gap,null);
  assert.equal(build([a],{threshold:'-1',metric:'x'}).trial.threshold,null);
  const empty=analyze({topic,idea,groups:[],results:[paper('P13',both,{},[])]});
  assert.equal(empty.trial,null);assert.equal(empty.lead,null);
  const md=report(pair);
  for(const word of ['技术差异','反证','修改建议','创造性讨论','判别实验','P10','P11','第 7 页','sha-P10','截断','R3','未执行','不代表','Fixed split','Budget drift','encoding gate','noisy &lt;input&gt;','https://example.invalid/P10'])assert.ok(md.includes(word),word);
  assert.doesNotMatch(md,/<script>|<input>|可直接授权|证实首创/);
  assert.equal(report(pair),md,'stable reproducible report');
  console.log('PASS: two-source hypothesis, joint-witness veto, directional thresholds, controlled ablations and escaped provenance.');
}
test().catch(e=>{console.error(e);process.exitCode=1});

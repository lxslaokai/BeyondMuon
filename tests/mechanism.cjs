const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path');
const read=n=>fs.readFileSync(path.join(__dirname,'../agent/ui/'+n+'.js'),'utf8');
Object.assign(globalThis,require('node:vm').runInNewContext(read('evidence')+'\n'+read('lens')+'\n;({Lens,Evidence})'));
async function run(){
  const {review}=await import('../agent/ui/review.mjs');
  const {analyze}=await import('../agent/ui/innovation.mjs');
  const {align,markdown}=await import('../agent/ui/mechanism.mjs');
  const groups=[['分块压缩']],idea={title:'Synthetic',hits:['R1'],screen:{failed:[]}};
  const row=ref=>({ref,title:'Title '+ref,relation:'直接反查',ids:['R1'],url:'https://example.invalid/'+ref});
  const pdf=(ref,text,options={})=>review(row(ref),text===null?null:{ref,kind:'pdf',digest:ref,paper:{pages:1,textPages:[{page:1,text,...options}]}},groups);
  const claim=claims=>review(row('T01'),{ref:'T01',kind:'claims',code:'ZZ1000A1',claims},groups);
  const build=(results,terms=groups)=>analyze({topic:'Title P01',idea,groups:terms,results});
  const seed=pdf('P01','摘要。若大小超过阈值，对矩阵执行分块压缩，然后归一化。',{bodyRanges:[[3,27]]});
  const sentence='When the size exceeds the threshold, we compress the matrix block by block, then normalize it.';
  const external=pdf('P02','😀 '+sentence);
  const m=build([seed,external]),prior=JSON.stringify(m),v=align(m);
  assert.equal(v.pairs.length,1);assert.equal(m.ranked.length,0);assert.equal(JSON.stringify(m),prior);
  const pair=v.pairs[0];assert.equal(pair.left.base,true);assert.equal(pair.right.base,false);
  assert.equal(pair.left.object,'矩阵');assert.equal(pair.right.object,'矩阵');assert.equal(pair.kind,'similar');
  assert.equal(pair.right.order,pair.left.order);assert.ok(pair.left.order);assert.ok(pair.left.trigger);
  for(const f of [pair.left,pair.right]){
    const {h,r}=f;assert.equal(h.text.slice(h.start,h.start+h.term.length),h.term);
    assert.equal(r.doc.paper.textPages[0].text.slice(h.offset,h.offset+h.term.length),h.term);
    assert.equal(h.quote.slice(h.within,h.within+h.term.length),h.term);
  }
  assert.deepEqual(align(m),v);assert.match(pair.experiment,/撤回/);
  const delta=text=>align(build([seed,pdf('P02',text)])).pairs[0];
  for(const [text,key] of [[sentence.replace('matrix','gradient'),'对象'],[sentence.replace(/^When.*?,/,'At every step,'),'触发'],
    ['We normalize the matrix, then compress the matrix block by block.','顺序'],[sentence.replace('exceeds','falls below'),'触发']]){
    const x=delta(text);assert.equal(x.kind,'different',text);assert.match(x.difference,new RegExp(key));assert.ok(x.experiment.includes(key));
  }
  const unknown=delta('We compress block by block.');assert.equal(unknown.kind,'incomplete');
  console.log('PASS: bilingual operation alignment, exact UTF-16 offsets, object, trigger direction, order and missing context; literal ranking unchanged.');
  for(const text of ['We do not compress the matrix block by block.','We compare against methods that compress the matrix block by block.',
    'We could compress the matrix block by block.','Prior work compresses the matrix block by block.','未来可以对矩阵执行分块压缩。','比较了对矩阵执行分块压缩的方法。']){
    const x=align(build([seed,pdf('P02',text)]));assert.equal(x.pairs.length,0,text);assert.ok(x.cautions.length,text);
  }
  const both=align(build([seed,pdf('P02','We may compress the matrix block by block. '+sentence)]));
  assert.equal(both.pairs.length,1);assert.equal(both.cautions.length,1);
  for(const doc of [pdf('P02',null),pdf('P02',sentence,{bodyRanges:[]}),claim('no numbered claims'),
    review(row('P02'),{ref:'P02',kind:'excerpt',paper:{parts:[{label:'摘要',text:sentence}]}},groups),{...external,doc:{...external.doc,digest:'P01'}}]){
    assert.equal(align(build([seed,doc])).pairs.length,0);
  }
  assert.equal(align(build([seed,external],[['unrelated']])).pairs.length,0);
  assert.equal(align(build([seed,external],[])).pairs.length,0);
  const split=align(build([seed,claim('1. 一种对矩阵执行分块压缩的处理方法。\n2. 一种在大小超过阈值时执行归一化的处理方法。')]));
  assert.equal(split.pairs.length,1);assert.equal(split.pairs[0].right.h.number,1);assert.equal(split.pairs[0].right.trigger,'');
  assert.equal(split.pairs[0].kind,'incomplete');
  assert.equal(align(build([seed,claim('1. 一种根据大小超过阈值选择矩阵的方法。\n2. 根据权利要求 1 所述的方法，对矩阵执行分块压缩。')])).pairs[0].right.trigger,'');
  console.log('PASS: separate cautions, abstracts, metadata, seed copies, scope and single-claim isolation including linked claims.');
  const exclude=align(build([seed,claim('1. 一种不包含分块压缩的矩阵处理方法。')]));
  assert.equal(exclude.pairs.length,0);assert.equal(exclude.cautions[0].reason,'疑似否定');
  const branch=align(build([seed,pdf('P02','若大小超过阈值，执行梯度裁剪，否则对矩阵执行分块压缩。')]));
  assert.equal(branch.pairs.length,0);assert.equal(branch.cautions[0].trigger,'');
  const citation=align(build([pdf('P01','我们使用梯度裁剪。'),pdf('P02','We use gradient accumulation, whereas Lee (2022) uses gradient clipping.')],[['梯度裁剪']]));
  assert.equal(citation.pairs.length,0);assert.ok(citation.cautions.length);
  console.log('PASS: negative claim, ambiguous branches and author-year comparisons never become adopted steps.');
  const alt=align(build([pdf('P13','We orthogonalize the update matrix.'),pdf('P14','对更新矩阵进行正交化。')],[['orthogonalized update']]));
  assert.equal(alt.pairs.length,1);assert.equal(alt.pairs[0].kind,'similar');
  const custom=align(build([pdf('P11','We apply the custom filter to gradients.'),pdf('P12','我们使用特殊过滤器处理梯度。')],[['custom filter','特殊过滤器']]));
  assert.equal(custom.pairs.length,1);assert.match(custom.pairs[0].left.origin,/自定义/);
  const neg=align(build([pdf('P11','We use AdamW for vector parameters.'),pdf('P12','We use Adam for vector parameters.')],[['Adam']]));
  assert.equal(neg.pairs.length,0);
  const adam=text=>align(build([pdf('P11',text),pdf('P12','We use Adam for vector parameters.')],[['Adam']]));
  for(const text of ['We use Adam-W for vector parameters.','We use Adam-S for vector parameters.',
    'We use Muon for vector parameters instead of Adam.','We use gradient descent rather than Adam for vector parameters.']){
    assert.equal(adam(text).pairs.length,0,text);
  }
  const mixed=adam('We apply Adam to matrix parameters and Muon to vector parameters.');
  assert.ok(!mixed.pairs.length||mixed.pairs[0].left.object==='矩阵参数','do not borrow the other optimizer’s object');
  const pmc=(ref,text)=>review(row(ref),{ref,kind:'excerpt',url:'https://europepmc.org/articles/PMC123',paper:{pmcid:'PMC123',parts:[{label:'正文第 1 段',text}]}},groups);
  assert.equal(align(build([pmc('P03',sentence),pmc('P04',sentence)])).pairs.length,0,'one PMC source cannot provide an independent pair');
  console.log('PASS: optimizer variants, substituted methods, mixed objects and duplicate open-text identities.');
  const maps=new Map([[pair.id,'different']]);const md=markdown(v,maps);
  assert.match(md,/人工：有区别/);assert.match(md,/P01.*第 1 页/);assert.match(md,/P02.*第 1 页/);assert.match(md,/未执行/);
  assert.equal(markdown(v,maps),md);assert.doesNotMatch(markdown(align(build([seed])),maps),/人工：有区别/);
  const unsafe=align(build([seed,pdf('P02',sentence.replace('matrix','matrix <script> [link]'))]));
  assert.doesNotMatch(markdown(unsafe,maps),/<script>|人工：有区别/);
  console.log('PASS: distinct external papers, custom aliases, Adam versus AdamW, escaped report and exact-pair decisions.');
}
run().catch(e=>{console.error(e);process.exitCode=1;});

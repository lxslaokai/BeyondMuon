// The same evidence rules run in the desktop client and in the offline Android asset.
const {strict:assert}=require('node:assert');
const {readFileSync,existsSync}=require('node:fs');
const {join}=require('node:path');
const {runInNewContext}=require('node:vm');
const read=name=>readFileSync(join(__dirname,'../agent/ui',name+'.js'),'utf8');
assert.ok(existsSync(join(__dirname,'../agent/ui/lens.js')),'local comparison module is missing');
const {Lens,Evidence}=runInNewContext(read('evidence')+'\n'+read('lens')+'\n;({Lens,Evidence})');
const papers=[{title:'Trial',pmcid:'PMC123',doi:'10.1234/test',parts:[
  {label:'摘要',text:'We propose a graph encoder. The F1 score was 0.45.'},
  {label:'正文第 6 段 · Methods',text:'We propose a gated encoder. The update is x = W h + b.'},
  {label:'正文第 7 段 · Results',text:'On the Cora dataset, the F1 score was 0.825. An ablation removes graph edges.'},
  {label:'正文第 9 段 · Limitations',text:'A limitation is the use of a single evaluation site.'}]},
  {title:'Only a title: ablation and gated encoder',doi:'10.1234/b',parts:[]},
  {kind:'pdf',title:'PDF',parts:[{label:'第 1 页',text:'我们提出一种注意力机制。'}],
    textPages:[{page:1,text:'我们提出一种注意力机制。'},{page:37,text:'模型使用邻居采样。消融实验表明去掉门控后准确率下降 2.1%。'}]}];
const before=JSON.stringify(papers);
const matrix=Lens.matrix(papers);
const pageScope=[{title:'Example',parts:[],textPages:[{page:3,text:'We propose a method. References A cited corpus.',analysisRanges:[[0,20]]},
  {page:4,text:'A cited dataset.',analysisRanges:[]},{page:5,text:'We test an ablation.',analysisRanges:[[0,20]]}]}];
assert.equal(Lens.matrix(pageScope)[0][2],null);
assert.equal(Lens.matrix(pageScope)[0][4].page,5);
assert.equal(Lens.compare(pageScope,Lens.parse('cited'),[]).state,'incomplete');
assert.equal(Lens.compare(pageScope,Lens.parse('ablation'),[]).state,'together');
const adverse=Lens.matrix([{parts:[{label:'实验记录',text:'主判据失败。反例：这里只是一条特定种子上的较长样本描述，不能代替主要结论。'}]}]);
assert.equal(adverse[0][5].quote,'主判据失败。');
assert.equal(matrix[0].length,6);
assert.equal(matrix[0][0].ref,'1.2');assert.match(matrix[0][1].quote,/x = W h/);
assert.match(matrix[0][2].quote,/Cora/);assert.match(matrix[0][3].quote,/0\.825/);
assert.match(matrix[0][4].quote,/ablation/);assert.equal(matrix[0][5].ref,'1.4');
assert.ok(matrix[1].every(x=>!x));assert.equal(matrix[2][4].page,37);
for(const [i,row] of matrix.entries())for(const hit of row.filter(Boolean)){
  const source=hit.page?papers[i].textPages.find(x=>x.page===hit.page):papers[i].parts[+hit.ref.split('.')[1]-1];
  assert.ok(source.text.includes(hit.quote),'excerpt must be literal');
}
console.log('PASS: six evidence fields, literal excerpts, body priority, local p37 beyond samples, metadata excluded');
const groups=Lens.parse('gated encoder | 门控编码器\nneighbor sampling | 邻居采样');
assert.equal(groups.length,2);
for(const invalid of ['','X\nx','a|b\nb|c','a\nb\nc\nd\ne\nf\ng','a|','one'.repeat(41)])assert.throws(()=>Lens.parse(invalid));
const result=Lens.compare(papers,groups,[]);
assert.equal(result.state,'distributed');assert.equal(result.rows[1].count,0);
assert.match(result.next,/\[1\].*neighbor sampling.*\[3\]/);
const partial=Lens.compare(papers,Lens.parse('gated encoder\nfeature z'),[]);
assert.match(partial.next,/\[1\].*feature z/);
assert.equal(result.rows[2].hits[1].page,37);assert.equal(result.rows[0].hits[0].ref,'1.2');
assert.equal(Lens.compare(papers,Lens.parse('gate\nsample'),[]).state,'incomplete');
assert.equal(Lens.compare([papers[1]],groups,[]).state,'unavailable');
assert.equal(Lens.compare([{parts:[{text:'Our method does not use gated encoders or neighbor sampling.',label:'摘要'}]}],Lens.parse('gated encoders\nneighbor sampling'),[]).rows[0].hits[0].caution,true);
const claim=Lens.claim('cn1234567a','2','一种采用门控编码器、结合邻居采样的处理方法。');
assert.throws(()=>Lens.claim('not an ID','0','bad'));assert.throws(()=>Lens.claim('CN1234567A','1',''));
const local=Lens.compare(papers,groups,[claim]);
assert.equal(local.state,'together');assert.equal(local.rows.at(-1).count,2);
assert.match(local.next,/\[P1\].*权项/);
assert.equal(local.rows.at(-1).hits[1].ref,'P1');
assert.equal(Lens.compare([],groups,[{...claim,text:'门控编码器'}, {...claim,number:3,text:'邻居采样'}]).state,'distributed');
assert.equal(Lens.compare([{parts:[{text:'A gated-encoder for NEIGHBOR sampling.',label:'摘要'}]}],groups,[]).state,'together');
assert.equal(JSON.stringify(papers),before);
console.log('PASS: synonyms, token boundaries, negation flag, independent claims, unavailable vs no match, no source mutation');
const review=Lens.session(papers);
review.claims=[claim];review.groups=groups;review.reason='Test <img src=x> [unsafe](bad)';review.verdict='reject';review.source='P1';
const markdown=Evidence.markdown('test',papers);
assert.match(markdown,/六维对读/);assert.match(markdown,/第 37 页/);assert.match(markdown,/0\.825/);
assert.match(markdown,/CN1234567A/);assert.match(markdown,/权利要求 2/);assert.match(markdown,/撤回/);
assert.doesNotMatch(markdown,/<img|\[unsafe\]\(bad\)/);assert.match(markdown,/仅题录/);
const other=JSON.parse(before);assert.equal(Lens.session(other).claims.length,0);
Lens.inherit(papers,other,true);assert.equal(Lens.session(other).verdict,'reject');
const more=[...papers,{title:'new',parts:[]}];Lens.inherit(papers,more,false);
assert.equal(Lens.session(more).verdict,'pending');assert.equal(Lens.session(more).claims.length,1);
assert.doesNotMatch(Evidence.markdown('test',more),/unsafe/);
console.log('PASS: source-labelled Markdown, inert input, history isolation and stale judgement reset');
const batch=`权利要求
1. 一种数据处理方法，包括使用门控编码器，
并令系数为 0.25。
2、根据权利要求1所述的方法，进一步包括邻居采样。
3. The method of claim 2, further comprising masked pooling.
4. 根据权利要求1至3中任一项所述的方法，还包括误差估计。`;
assert.equal(typeof Lens.importClaims,'function','support numbered claim sheets');
const cs=Lens.importClaims([], 'CN 1234567 A','',batch);
assert.equal(cs.length,4);assert.match(cs[0].text,/0\.25/);
const info=Lens.dependencies(cs);
assert.deepEqual(Array.from(info,x=>x.status),['root','linked','linked','ambiguous']);
assert.deepEqual(Array.from(info[2].path),[2,1,0]);
const inherited=Lens.compare([],Lens.parse('门控编码器\n邻居采样\nmasked pooling'),cs);
assert.equal(inherited.state,'chain');assert.deepEqual(Array.from(inherited.rows[2].hits,h=>h.ref),['P1','P2','P3']);
assert.equal(inherited.rows[3].count,0);
assert.equal(Lens.compare([],Lens.parse('门控编码器\n误差估计'),cs).state,'distributed');
const unrelated=[{...cs[0],id:'US123456B2'},...cs.slice(1)];
assert.equal(Lens.dependencies(unrelated)[1].status,'missing');
assert.equal(Lens.dependencies(unrelated)[2].status,'missing');
assert.equal(Lens.compare([],groups,unrelated).state,'distributed');
for(const text of ['The method of claim 1, or 2, comprising sampling.', '根据权利要求1，或2所述的方法，加入一个步骤。',
  'The method of claim 1 or 2, comprising sampling.', '根据权利要求1、2所述的方法，加入一个步骤。','The apparatus of any preceding claim, with a controller.', '根据权利要求1所述的方法或根据权利要求2所述的装置。']){
  assert.equal(Lens.dependencies([cs[0],cs[1],{...cs[2],text}])[2].status,'ambiguous');
}
assert.equal(Lens.dependencies([{...cs[2],text:'The method of claim 3, including inversion.'}])[0].status,'invalid');
for(const raw of ['没有编号的第一条权利要求\n'+batch,batch+'\n1. 重复的权项应拒绝整批导入。',batch+'\n5. 短句',batch+'\n5. '+ 'z'.repeat(4001)]){
  assert.throws(()=>Lens.importClaims([],cs[0].id,'',raw));
}
assert.throws(()=>Lens.importClaims(cs,cs[0].id,'',batch));assert.equal(cs.length,4);
assert.throws(()=>Lens.importClaims([],cs[0].id,'',Array.from({length:25},(_,i)=>`${i+1}. A method for processing data.`).join('\n')));
assert.equal(Lens.importClaims(cs,'US123456B2','1',cs[0].text).length,5);
assert.throws(()=>Lens.importClaims([],cs[0].id,'1',batch));
const sheet=[];Object.assign(Lens.session(sheet),{claims:cs,groups});
assert.match(Evidence.markdown('test',sheet),/P3 → P2 → P1/);
console.log('PASS: atomic bilingual claim import, same-publication chain and real source IDs, no alternative merging');
const point={text:'对比',refs:['1.2','3.1']};
const pair={...point,relation:'partial',quotes:['propose a gated encoder','我们提出一种注意力机制']};
const report={comparison:point,limitations:point,hypothesis:point,test:point,turns:[]};
assert.equal(Evidence.valid(papers,report),true);
for(const item of [null,[],{...pair,relation:'novel'},{...pair,refs:['1.2','1.3']},
  {...pair,quotes:['propose a gated encoder','不同的实验没有出现']},{...pair,quotes:[pair.quotes[0],null]}]){
  assert.equal(Evidence.valid(papers,{...report,contrasts:[item]}),false,'invalid semantic pair must not load');
}
const compared={...report,contrasts:[pair]};assert.equal(Evidence.valid(papers,compared),true);
assert.match(Evidence.markdown('test',papers,compared),/部分重合[\s\S]+\[1\.2\] propose a gated encoder/);
console.log('PASS: legacy reports, distinct semantic pair, wrong quote refused, two-source Markdown');
assert.equal(typeof Lens.trial,'function','require evidence before proposing an experiment');
const experiment=Lens.trial(papers,groups,result);
assert.equal(experiment.kind,'combine');assert.match(experiment.hypothesis,/gated encoder.*neighbor sampling/);
assert.match(experiment.metric,/F1/);assert.match(experiment.reject,/不高于/);
assert.deepEqual(Array.from(experiment.sources,x=>x.ref),['1.2','3:p37','1.3']);
assert.match(experiment.warning.quote,/single evaluation site/);
assert.equal(Lens.trial(papers,groups,local).kind,'review','an unverified full match blocks a new combination');
assert.equal(Lens.trial(papers,groups,Lens.compare([],groups,cs)).kind,'review');
const fixture=(a,b)=>[{title:'A',parts:[{text:a,label:'Methods'}]},{title:'B',parts:[{text:b,label:'Methods'}]}];
const plan=p=>Lens.trial(p,groups,Lens.compare(p,groups,[]));
assert.equal(plan(fixture('We use a gated encoder.','We use neighbor sampling.')).kind,'gap');
assert.equal(plan(fixture('We use a gated encoder. RMSE = 3.','We do not use neighbor sampling.')).kind,'gap');
assert.equal(plan(fixture('We use a gated encoder. RMSE = 3.','Only metadata.')).kind,'gap');
assert.match(plan(fixture('We use a gated encoder. RMSE = 3.','We use neighbor sampling.')).reject,/不低于/);
const sample=fixture('We use a gated encoder. RMSE = 3.','We use neighbor sampling.');
Lens.session(sample).groups=groups;
assert.match(Evidence.markdown('test',sample),/否证条件.*RMSE.*不低于/);
assert.equal(plan(fixture('We use a gated encoder. RMSE = 3.','We use a gated encoder. RMSE = 3.')).kind,'gap');
console.log('PASS: sourced candidate, opposite metric directions, missing evidence, negation and prior overlap gates');

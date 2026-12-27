const assert=require('node:assert/strict');
const {readFileSync,existsSync}=require('node:fs');
const path=require('node:path');
const root=path.join(__dirname,'../agent/ui');
const read=name=>readFileSync(path.join(root,name+'.js'),'utf8');
Object.assign(globalThis,require('node:vm').runInNewContext(read('evidence')+'\n'+read('lens')+'\n;({Lens,Evidence})'));
async function test(){
  assert.ok(existsSync(path.join(root,'review.mjs')),'missing original comparison rules');
  const {scope,review,summary,markdown,draft}=await import('../agent/ui/review.mjs');
  const row={ref:'P01',title:'Gated encoder',url:'https://arxiv.org/abs/2401.12345',hits:['R1'],snippet:'gated encoder and neighbor sampling'};
  const patent={...row,ref:'T02',title:'Patent',hits:['R2'],url:'https://example.invalid/US1234567A1'};
  const idea={title:'Check <script>',hits:['R2','R3'],screen:{features:[{term:'gated encoder'},{term:'neighbor sampling'}],failed:['R3']}};
  const data={ideas:[idea,{hits:['R4']}],papers:[row,{...row,ref:'P02',hits:['R4']},{...row,ref:'P03',hits:['R3']}],
    patents:[patent],trace:[{id:'R1'},{id:'R2'},{id:'R3',error:'HTTP 503'},{id:'R4'}]};
  const scoped=scope(data,idea),paper=scoped.find(x=>x.ref==='P01'),right=scoped.find(x=>x.ref==='T02');
  assert.equal(scoped.length,2);assert.equal(paper.relation,'主题参照');assert.equal(right.relation,'直接反查');
  const groups=Lens.parse(draft(idea));
  const check=doc=>review(paper,doc,groups);
  assert.equal(check(null).state,'unread');
  const pdf=(...textPages)=>({kind:'pdf',ref:'P01',local:true,identity:'首页题名匹配',at:'2026-12-18',digest:'sha',url:row.url,
    paper:{textPages,parts:[{label:'摘要',text:row.snippet}],pages:9,scanned:8,clipped:true}});
  const muted=check(pdf({page:1,text:row.snippet,bodyRanges:[]},{page:2,text:'Gated encoder We do not use neighbor sampling.'},
    {page:3,text:row.snippet,analysisRanges:[]}));
  assert.equal(muted.count,0);assert.equal(muted.hits[0].positive,null);assert.equal(muted.hits[1].negative.page,2);
  assert.match(muted.coverage,/截断/);
  const doc=pdf({page:4,text:'We do not use gated encoder. We propose a gated-encoder. Equation (3): x = y + z.'},
    {page:7,text:'Algorithm 2: perform neighbor sampling. Experiments show accuracy is 0.91.'});
  const seen=check(doc);assert.equal(seen.count,2);assert.equal(seen.state,'paper');
  assert.ok(seen.hits[0].negative);assert.match(seen.hits[0].positive.quote,/gated-encoder/);
  assert.equal(seen.hits[1].positive.page,7);assert.equal(seen.anchors.filter(a=>a.hit).length,4);
  for(const {hit} of seen.anchors)assert.ok(doc.paper.textPages.find(p=>p.page===hit.page).text.includes(hit.quote));
  const extracted=check({kind:'excerpt',ref:'P01',paper:{parts:[{label:'摘要',text:row.snippet},
    {label:'正文第 7 段 · Methods',text:'We use a gated encoder for neighbor sampling.'}]}});
  assert.equal(extracted.state,'sentence');assert.match(extracted.hits[0].positive.label,/第 7 段/);
  assert.equal(check({...doc,ref:'P02'}).state,'unread');
  assert.equal(review(paper,pdf({page:1,text:'We use photographic imaging.'}),[['graph']]).count,0);
  assert.equal(review(paper,pdf({page:1,text:'We use orthogonalized updates.'}),[['orthogonalized update']]).count,1);
  const refs=review(paper,pdf({page:1,text:'Adam et al., 2014; As discussed in Algorithm 2, the validation loss rises. Experiments on 30 cases.'},
    {page:5,text:'Algorithm 1 Coupled iteration. Require: M, K Ensure: Q. We conduct our experiments on 10 datasets.'}),[['adam']]);
  assert.equal(refs.count,0,'citation author is not a technical step');
  assert.equal(refs.anchors[2].hit.page,5,'prefer the actual pseudocode');
  assert.equal(refs.anchors[3].hit.page,5,'prefer the experimental setup');
  const spanning=review(paper,pdf({page:3,text:'We built a long sentence about sampling.  '+('abc  '.repeat(30))+'matrix optimizer and attention.'}),[['matrix optimizer']]);
  const h=spanning.hits[0].positive;
  assert.equal(h.text.slice(h.start,h.start+h.term.length),h.term);
  assert.equal(h.quote.slice(h.within,h.within+h.term.length),h.term);
  console.log('PASS: scoped sources, metadata exclusion, page ranges, precise witnesses, negation, anchors and coverage.');
  const claims=claims=>review(right,{kind:'claims',ref:'T02',claims,code:'US1234567A1',url:patent.url,at:'2026-12-18'},groups);
  const first='1. A method comprising a gated encoder.\n';
  const split=claims(first+'2. A method comprising neighbor sampling.');
  assert.equal(split.state,'split');assert.equal(split.count,1);
  const chain=claims(first+'2. The method of claim 1, further comprising neighbor sampling.');
  assert.equal(chain.state,'chain');assert.equal(chain.hits[0].positive.number,1);assert.deepEqual(Array.from(chain.path),[2,1]);
  assert.equal(claims(first+'2. The method of claim 1 or 3, using neighbor sampling.').state,'split');
  assert.equal(claims('2. The method of claim 1 comprising neighbor sampling.').state,'partial');
  assert.equal(claims('1. Combining a gated encoder and neighbor sampling.').state,'claim');
  assert.equal(claims('Unnumbered gated encoder with neighbor sampling.').state,'unparsed');
  assert.equal(claims('1. A method using a gated encoder. 2. A method using neighbor sampling.').state,'unparsed');
  assert.equal(claims('1. A method using a gated encoder at 1.25 V.').state,'partial');
  assert.equal(claims('1. The device uses a gated encoder without neighbor sampling.').state,'partial');
  const one=check(pdf({page:1,text:'We propose a gated encoder.'}));
  const two=claims('1. The device uses neighbor sampling.');
  assert.equal(summary([one,two],groups).state,'distributed');
  assert.equal(summary([check(null)],groups).state,'unread');
  const md=markdown(idea,groups,[seen,chain],{'T03':'HTTP 503'});
  for(const term of ['P01','主题参照','第 7 页','US1234567A1','权利要求 1','T02','R3','HTTP 503','截断','否定','不代表'])assert.ok(md.includes(term),term);
  assert.doesNotMatch(md,/<script>|do not copy/);
  console.log('PASS: single claims, strict chain, split, ambiguous, unparsed, cross-document guard and Markdown provenance.');
}
test().catch(e=>{console.error(e);process.exitCode=1});

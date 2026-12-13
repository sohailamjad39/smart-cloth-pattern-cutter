const path=require('path'),fs=require('fs');
require(path.resolve(__dirname,'../webapp/js/core.js'));
const S=globalThis.SCPC, dt=path.resolve(__dirname,'../dataset_tools');
const T=JSON.parse(fs.readFileSync(dt+'/templates.json','utf8')), J=JSON.parse(fs.readFileSync(dt+'/sample_jobs.json','utf8')).jobs;
let fail=0; const key=p=>p.map(q=>q.join(',')).sort().join(';');
for(const j of J){
  const r=S.buildPieces(T,j.template,j.measurements_in,j.allowances_in);
  if(r.pieces.length!==j.pieces.length){console.log('COUNT',j.job_id,r.pieces.length,j.pieces.length);fail++;}
  j.pieces.forEach((e,i)=>{const g=r.pieces[i]; if(!g||key(g.polygon)!==key(e.polygon_in)||Math.abs(g.area-e.area_in2)>0.01){console.log('PIECE',j.job_id,e.piece,e.copy,JSON.stringify(g&&g.polygon),JSON.stringify(e.polygon_in));fail++;}});
  const area=r.pieces.reduce((s,p)=>s+p.area,0);
  const lay=S.nest(r.pieces,j.cloth.length_in,j.cloth.width_in);
  console.log(j.job_id,j.template,j.case,'area',area,'exp',j.pieces_area_in2,'best%',lay.bestPossiblePct,'exp',j.best_possible_utilization_pct,'placed',lay.placements.length,'unplaced',lay.unplaced.length,'overlaps',lay.overlaps,'util',lay.utilizationPct,lay.ms+'ms');
  lay.placements.forEach(p=>{ if(!S.insideRect(p.polygon,j.cloth.length_in,j.cloth.width_in)){console.log('OUTSIDE',p.id);fail++;}});
  if(lay.overlaps) fail++;
  if(Math.abs(lay.bestPossiblePct-j.best_possible_utilization_pct)>0.02){console.log('BEST% mismatch');fail++;}
}
// jobs.jsonl from the generated test set: all must build identically
const lines=fs.readFileSync(path.resolve(__dirname,'../test_ds/jobs/jobs.jsonl'),'utf8').trim().split('\n');
let n=0,bad=0,ov=0,ts=0;
for(const ln of lines){const j=JSON.parse(ln);const r=S.buildPieces(T,j.template,j.measurements_in,j.allowances_in);n++;
  const a=r.pieces.reduce((s,p)=>s+p.area,0); if(Math.abs(a-j.pieces_area_in2)>0.05*r.pieces.length){bad++; if(bad<3)console.log('AREA',j.job_id,a,j.pieces_area_in2);}
  const lay=S.nest(r.pieces,j.cloth.length_in,j.cloth.width_in,{tries:20}); ov+=lay.overlaps; if(lay.tooSmallByArea!==(j.case==='too_small_by_area'))ts++; }
console.log('jobs.jsonl',n,'area mismatches',bad,'overlaps',ov,'tooSmall flag mismatches',ts);
// formula + misc
console.log(S.evaluate('max(hip - chest + 4.5, 4)',{hip:42,chest:40}), S.validateMeasurements(T,'kurta',{chest:40,waist:36,hip:42,shoulder:17.5,sleeve:24,length:40,neck:30}));
const pdf=S.pdfLayout(S.nest(S.buildPieces(T,'kurta',J[0].measurements_in,J[0].allowances_in).pieces,70,44),{title:'t'}); fs.writeFileSync(path.resolve(__dirname,'out_test.pdf'),pdf,'latin1');
process.exit(fail||bad||ov?1:0);

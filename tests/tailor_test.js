const fs=require('fs'),path=require('path');require('../webapp/js/core.js');require('../webapp/js/tailor.js');
const S=SCPC,TL=SCPCTailor,T=JSON.parse(fs.readFileSync(path.resolve(__dirname,'../dataset_tools/templates.json'),'utf8'));
const cust=fs.readFileSync(path.resolve(__dirname,'../dataset_tools/customers_sample.csv'),'utf8').trim().split(/\r?\n/);const hdr=cust[0].split(',');
const rows=cust.slice(1).map(l=>Object.fromEntries(l.split(',').map((v,i)=>[hdr[i],v])));
const col=m=>m==='length'?'garment_length_in':m+'_in';
function selfX(P){for(let i=0;i<P.length;i++)for(let j=i+2;j<P.length;j++){if(i===0&&j===P.length-1)continue;
 const a=P[i],b=P[(i+1)%P.length],c=P[j],d=P[(j+1)%P.length];const cr=(o,p,q)=>(p[0]-o[0])*(q[1]-o[1])-(p[1]-o[1])*(q[0]-o[0]);
 const d1=cr(c,d,a),d2=cr(c,d,b),d3=cr(a,b,c),d4=cr(a,b,d);if(((d1>1e-9&&d2<-1e-9)||(d1<-1e-9&&d2>1e-9))&&((d3>1e-9&&d4<-1e-9)||(d3<-1e-9&&d4>1e-9)))return true;}return false;}
let bad=0,ov=0,n=0;const allow={seam:0.5,hem:1.5,ease:1};
for(const r of rows){for(const g of [r.template,'shalwar']){const meas={};TL.fields(T,g).forEach(f=>{if(r[col(f)]!==undefined)meas[f]=+r[col(f)]});
 const d=TL.draft(T,g,meas,allow);for(const p of d.pieces){if(selfX(p.polygon)||!(p.area>0)){bad++;console.log('BAD',r.customer_id,g,p.id);}}
 const area=d.pieces.reduce((s,p)=>s+p.area,0);const W=g==='shalwar'?54:44;const L=Math.ceil(area/W/0.6);
 const lay=S.nest(d.pieces,L,W,{tries:30});ov+=lay.overlaps;n++;if(lay.unplaced.length)console.log('UNPLACED',r.customer_id,g,L,lay.unplaced.length);
 for(const pl of lay.placements) if(!S.insideRect(pl.polygon,L,W,1e-3)){bad++;console.log('OUT',pl.id)}}}
console.log('drafts',n,'bad',bad,'overlaps',ov);
const m0={chest:40,waist:36,hip:42,shoulder:17.5,sleeve:24,length:40,neck:15.5};const d=TL.draft(T,'kurta',m0,allow);
console.log('kurta est',JSON.stringify({armhole:d.measurements.armhole,bicep:d.measurements.bicep,wrist:d.measurements.wrist}));
d.pieces.forEach(p=>console.log(p.id.padEnd(16),'len',p.width.toFixed(2),'x wid',p.height.toFixed(2),'area',p.area.toFixed(0),'pts',p.polygon.length));
const q=TL.draft(T,'qameez',{chest:36,waist:30,hip:40,shoulder:14.5,sleeve:21,length:40,neck:14},allow);q.pieces.forEach(p=>console.log(p.id.padEnd(18),p.width.toFixed(2),'x',p.height.toFixed(2)));
const sh=TL.draft(T,'shalwar',{waist:34,hip:42,shalwar_length:40,bottom_width:9},allow);sh.pieces.forEach(p=>console.log(p.id.padEnd(12),p.width.toFixed(2),'x',p.height.toFixed(2)));
// overlap sanity: concave test
console.log('overlap tests',S.polyOverlap([[0,0],[4,0],[4,4],[0,4]],[[4,0],[8,0],[8,4],[4,4]]),S.polyOverlap([[0,0],[4,0],[4,4],[0,4]],[[3,1],[5,1],[5,2],[3,2]]),S.polyOverlap([[0,0],[10,0],[10,10],[6,10],[6,3],[4,3],[4,10],[0,10]],[[4.5,5],[5.5,5],[5.5,9],[4.5,9]]));
process.exit(bad||ov?1:0);

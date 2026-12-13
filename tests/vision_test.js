const fs=require('fs'),path=require('path');require('../webapp/js/core.js');require('../webapp/js/vision.js');
const dir=process.argv[2],man=JSON.parse(fs.readFileSync(dir+'/manifest.json'));const res=[];
for(const m of man){const data=new Uint8ClampedArray(fs.readFileSync(path.join(dir,m.name+'.bin')));
 const r=SCPCVision.detectCloth({data,width:m.w,height:m.h});const gt=SCPC.orderCorners(m.corners.map(c=>[c[0],c[1]]));
 const iou=SCPCVision.quadIoU(r.corners,gt,m.w,m.h,240);const ce=r.corners.reduce((s,c,i)=>s+Math.hypot(c[0]-gt[i][0],c[1]-gt[i][1]),0)/4;
 res.push({n:m.name,iou:+iou.toFixed(3),ce:+ce.toFixed(1),d:m.difficulty,bg:m.background,conf:r.confidence});}
res.forEach(r=>console.log(JSON.stringify(r)));const ious=res.map(r=>r.iou).sort((a,b)=>a-b);
console.log('N',res.length,'meanIoU',(ious.reduce((a,b)=>a+b)/ious.length).toFixed(3),'median',ious[ious.length>>1],'>=0.90:',(ious.filter(x=>x>=0.9).length/ious.length*100).toFixed(0)+'%');
const by={};res.forEach(r=>{(by[r.bg]=by[r.bg]||[]).push(r.iou)});for(const k in by)console.log(k,(by[k].reduce((a,b)=>a+b)/by[k].length).toFixed(3),by[k].length);

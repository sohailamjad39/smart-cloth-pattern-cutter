"""Run the app's own cloth detector (webapp/js/vision.js, via node) on every photo of one split.
Works in small batches so raw pixel files never take much disk. Writes one CSV row per photo.
usage: python eval_detector_split.py <dataset> <split> <out.csv>"""
import sys, os, csv, json, shutil, subprocess, tempfile
import cv2

ds, split, out = sys.argv[1], sys.argv[2], sys.argv[3]
here = os.path.dirname(os.path.abspath(__file__))
rows = [r for r in csv.DictReader(open(os.path.join(ds, 'labels', 'index.csv'), encoding='utf8')) if r['split'] == split]
JS = os.path.join(here, '_eval_batch.js')
open(JS, 'w').write("""
const fs=require('fs'),path=require('path');require(%r);require(%r);
const dir=process.argv[2],man=JSON.parse(fs.readFileSync(dir+'/manifest.json'));
for(const m of man){const data=new Uint8ClampedArray(fs.readFileSync(path.join(dir,m.name+'.bin')));
 const t=Date.now();const r=SCPCVision.detectCloth({data,width:m.w,height:m.h});const ms=Date.now()-t;
 const gt=SCPC.orderCorners(m.corners.map(c=>[c[0],c[1]]));
 const iou=SCPCVision.quadIoU(r.corners,gt,m.w,m.h,240);
 const ce=r.corners.reduce((s,c,i)=>s+Math.hypot(c[0]-gt[i][0],c[1]-gt[i][1]),0)/4;
 console.log(JSON.stringify({image:m.name+'.jpg',iou:+iou.toFixed(4),corner_err_px:+ce.toFixed(1),confidence:r.confidence,ms}));}
""" % (os.path.join(here, '..', 'webapp', 'js', 'core.js').replace('\\', '/'),
       os.path.join(here, '..', 'webapp', 'js', 'vision.js').replace('\\', '/')))
res = []
B = 40
for i in range(0, len(rows), B):
    tmp = tempfile.mkdtemp()
    man = []
    for r in rows[i:i + B]:
        name = r['image'][:-4]
        im = cv2.imread(os.path.join(ds, 'images', r['image']))
        open(os.path.join(tmp, name + '.bin'), 'wb').write(cv2.cvtColor(im, cv2.COLOR_BGR2RGBA).tobytes())
        lab = json.load(open(os.path.join(ds, 'labels', name + '.json'), encoding='utf8'))
        man.append({'name': name, 'w': im.shape[1], 'h': im.shape[0], 'corners': lab['corners_px']})
    json.dump(man, open(os.path.join(tmp, 'manifest.json'), 'w'))
    o = subprocess.run(['node', JS, tmp], capture_output=True, text=True, check=True).stdout
    res += [json.loads(l) for l in o.splitlines() if l.startswith('{')]
    shutil.rmtree(tmp)
    print(f'{len(res)}/{len(rows)}', flush=True)
with open(out, 'w', newline='', encoding='utf8') as f:
    w = csv.DictWriter(f, fieldnames=list(res[0].keys())); w.writeheader(); w.writerows(res)
print('wrote', out, len(res))

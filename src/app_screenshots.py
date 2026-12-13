"""Take real screenshots of the running web app (http://localhost:8765) with headless Chrome over CDP."""
import json, os, subprocess, sys, time, base64, urllib.request, tempfile
import websocket

OUT = sys.argv[1]; os.makedirs(OUT, exist_ok=True)
CHROME = r"C:\Program Files\Google\Chrome\Application\chrome.exe"
prof = tempfile.mkdtemp()
p = subprocess.Popen([CHROME, "--headless=new", "--remote-debugging-port=9333", "--user-data-dir=" + prof,
                      "--window-size=1440,900", "--hide-scrollbars", "about:blank"])
try:
    for _ in range(50):
        try:
            tabs = json.load(urllib.request.urlopen("http://127.0.0.1:9333/json")); break
        except Exception: time.sleep(0.2)
    ws = websocket.create_connection([t for t in tabs if t["type"] == "page"][0]["webSocketDebuggerUrl"], suppress_origin=True)
    n = [0]
    def cmd(m, **params):
        n[0] += 1; ws.send(json.dumps({"id": n[0], "method": m, "params": params}))
        while True:
            r = json.loads(ws.recv())
            if r.get("id") == n[0]: return r.get("result", {})
    def js(code):
        r = cmd("Runtime.evaluate", expression=code, awaitPromise=True, returnByValue=True)
        return r.get("result", {}).get("value")
    def shot(name, clip=None):
        kw = {"format": "png"}
        if clip: kw["clip"] = dict(clip, scale=1)
        d = cmd("Page.captureScreenshot", **kw)["data"]
        open(os.path.join(OUT, name), "wb").write(base64.b64decode(d)); print("saved", name)
    cmd("Emulation.setDeviceMetricsOverride", width=1440, height=900, deviceScaleFactor=1.5, mobile=False)
    cmd("Page.navigate", url="http://localhost:8765/"); time.sleep(3)
    W = "var w=ms=>new Promise(r=>setTimeout(r,ms)),$=id=>document.getElementById(id);"
    shot("01_photo_step.png")
    print(js(W + "(async()=>{document.querySelectorAll('#samples button')[2].click();await w(3500);return $('confPill').innerText})()"))
    shot("02_boundary.png")
    print(js("[...document.querySelectorAll('button')].filter(b=>b.offsetParent).map(b=>b.textContent.trim()).join(' | ')"))
    print(js(W + """(async()=>{try{const B=t=>[...document.querySelectorAll('button')].find(b=>b.offsetParent&&b.textContent.trim().startsWith(t));B('Next: cloth size').click();await w(900);if(!+$('clothL').value){$('clothL').value=80;$('clothW').value=50;$('clothL').dispatchEvent(new Event('input'));$('clothW').dispatchEvent(new Event('input'));}
      $('btnSizeNext').click();await w(800);
      [...document.querySelectorAll('#tpls button')].find(b=>b.dataset.key==='kurta').click();await w(400);
      const s=$('pickCustomer');const o=[...s.options].find(o=>/man · kurta/.test(o.textContent));s.value=o.value;s.dispatchEvent(new Event('change'));await w(600);
      window.scrollTo(0,0);return o.textContent}catch(e){return 'ERR '+e.message}})()"""))
    shot("03_garment.png")
    print(js(W + "(async()=>{try{$('btnMakeLayout').click();await w(4000);window.scrollTo(0,0);return $('stats').innerText.replace(/\\n/g,' ')}catch(e){return 'ERR '+e.message}})()"))
    shot("04_layout_on_photo.png")
    js(W + "(async()=>{[...$('viewToggle').querySelectorAll('button')].find(b=>/flat/i.test(b.textContent)).click();await w(1500);return 1})()")
    shot("05_layout_flat.png")
    print(js(W + "(async()=>{document.querySelector('#nav [data-view=dataset]').click();await w(2500);$('evalN').value='100';$('evalSplit').value='test';$('btnEval').click();for(let i=0;i<90&&$('btnEval').disabled;i++)await w(1000);window.scrollTo(0,0);return $('dsStats').innerText.slice(0,80).replace(/\\n/g,' ')})()"))
    shot("06_dataset_page.png")
    js("(async()=>{document.getElementById('evalOut').scrollIntoView();return 1})()"); time.sleep(1)
    shot("07_dataset_eval.png")
    ws.close()
finally:
    p.terminate()

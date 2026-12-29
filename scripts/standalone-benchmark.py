"""End-to-end measurements of an unmodified local Web ZIP in a new browser."""
import functools
import json
import tempfile
import threading
import time
import zipfile
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from playwright.sync_api import sync_playwright

root=Path(__file__).resolve().parents[1]
report=root/"reports"/"standalone-benchmark.json"
results=[]
def now():
    return time.perf_counter()*1000

class Silent(SimpleHTTPRequestHandler):
    def log_message(self,*args):pass

with tempfile.TemporaryDirectory() as tmp, sync_playwright() as p:
    folder=Path(tmp)
    with zipfile.ZipFile(root/"dist/ripple-web-0.3.0.zip") as archive:
        archive.extractall(folder/"app")
    server=ThreadingHTTPServer(("127.0.0.1",0),functools.partial(Silent,directory=str(folder/"app")))
    threading.Thread(target=server.serve_forever,daemon=True).start()
    browser=p.chromium.launch(args=['--enable-webgl','--use-angle=swiftshader','--enable-unsafe-swiftshader','--enable-precise-memory-info'])
    for count in (32,1000,10000,50000):
        print(count,flush=True)
        corpus=folder/f"{count}.zip"
        with zipfile.ZipFile(corpus,'w',compression=zipfile.ZIP_STORED) as z:
            for i in range(count):
                links="" if i%17==0 else " ".join(f"[[{(i+d)%count}]]" for d in ([1,2,3,5,7,8,9,10] if i%5==0 else [1,27]))
                z.writestr(f"Group{i//100}/{i}.md",f"# Note {i}\n\n{links}\n\n"+("ocean "*(1+i%64)))
        page=browser.new_page(viewport={"width":1440,"height":900},locale="en-US")
        page.set_default_timeout(180000)
        errors=[]
        page.on("pageerror",lambda exc:errors.append(str(exc)))
        page.goto(f"http://127.0.0.1:{server.server_port}/")
        page.wait_for_function("document.querySelector('#save-state').textContent==='Local only'")
        start=now()
        page.locator("#documents").set_input_files(str(corpus))
        page.locator(f'canvas[data-visible-count="{count}"][data-draw-ms]').wait_for()
        imported=now()-start
        observations=[]
        for mode in ["frontier","dense","cluster","galaxy"]:
            start=now()
            if mode!="frontier":
                page.locator(f'#modebar button[aria-label="{mode.title()}"]').click()
            canvas=page.locator(f'canvas[data-mode="{mode}"][data-draw-ms]')
            canvas.wait_for()
            init=now()-start
            box=canvas.bounding_box()
            x,y=box["x"]+box["width"]*.2,box["y"]+box["height"]*.24
            start=now()
            page.mouse.move(x,y)
            page.mouse.down(button="right" if mode=="galaxy" else "left")
            page.mouse.move(x+45,y+30,steps=4)
            page.mouse.up(button="right" if mode=="galaxy" else "left")
            page.evaluate("()=>new Promise(requestAnimationFrame)")
            pan=now()-start
            metrics=page.evaluate("""async()=>{
              const canvas=document.querySelector('canvas'),frames=[];
              let last=performance.now();
              for(let i=0;i<16;i++){
                canvas.dispatchEvent(new WheelEvent("wheel",{deltaY:i%2?100:-100,bubbles:true}));
                await new Promise(requestAnimationFrame);
                const t=performance.now();frames.push(t-last);last=t;
              }
              return {rafIntervalsMs:frames,contextMs:Number(canvas.dataset.contextMs||0),lastCpuSubmitMs:Number(canvas.dataset.drawMs),jsHeapMiB:performance.memory.usedJSHeapSize/1048576};
            }""")
            observations.append(dict(mode=mode,initWallMs=init if mode!="frontier" else None,panWallMs=pan,workers=len(page.workers),**metrics))
        page.locator('#modebar button[aria-label="Dense"]').click()
        page.locator('canvas[data-mode=dense]').wait_for()
        page.locator('button[aria-label="Fit graph"]').click()
        page.wait_for_timeout(250)
        # Click a known projected grid point, independently derived from its dimensions.
        point=page.evaluate("""n=>{
          const b=document.querySelector('canvas').getBoundingClientRect(),k=Math.ceil(Math.sqrt(n)),h=Math.ceil(n/k);
          const zoom=Math.max(.01,Math.min(2.5,(b.width-Math.min(b.width*.3,144))/Math.max(100,(k-1)*22),(b.height-Math.min(b.height*.3,164))/Math.max(100,(h-1)*22)));
          return [b.x+b.width/2+(k%2?0:11*zoom),b.y+b.height/2+(h%2?0:11*zoom)]
        }""",count)
        start=now()
        page.mouse.click(*point)
        page.locator("#details h1").wait_for()
        pick=now()-start
        assert not errors,errors
        results.append(dict(nodes=count,zipToFirstDrawMs=imported,gridPickToInspectorMs=pick,modes=observations))
        page.close()
        report.write_text(json.dumps(dict(environment=f"Chromium {browser.version} headless SwiftShader, 1440x900",scope="Single run. Wall times include automation. Frontier included in import. RAF is callback cadence, not presented FPS. JS heap excludes GPU and workers. No hardware GPU measurement.",results=results),indent=2)+"\n",encoding="utf-8")
    server.shutdown()
    browser.close()

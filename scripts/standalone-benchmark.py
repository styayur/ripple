"""End-to-end measurements of an unmodified local Web ZIP in a new browser."""
import argparse
import sys
import functools
import json
import tempfile
import threading
import time
import zipfile
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from playwright.sync_api import sync_playwright, expect

parser=argparse.ArgumentParser()
parser.add_argument("--root",type=Path,default=Path(__file__).resolve().parents[1])
parser.add_argument("--report",type=Path)
parser.add_argument("--instrument",action="store_true")
args=parser.parse_args()
root=args.root.resolve()
version=json.loads((root/"package.json").read_bytes())["version"]
report=args.report or root/"reports"/"standalone-benchmark.json"
results=[]
def now():
    return time.perf_counter()*1000

class Silent(SimpleHTTPRequestHandler):
    def log_message(self,*args):pass

# Observe public browser APIs in the unmodified archive. Start at the change event,
# independently of the historical Python set_input_files -> canvas wall clock.
probe = """()=>{
 const start=performance.now(), ms=()=>performance.now()-start, data={longTasksMs:[]};
 window.bench=data;
 const watcher=new PerformanceObserver(list=>{
   for(const e of list.getEntries()) if(e.startTime>=start)data.longTasksMs.push(e.duration);
 });
 watcher.observe({entryTypes:['longtask']});
 const tx=IDBDatabase.prototype.transaction;
 IDBDatabase.prototype.transaction=function(...args){
   const result=tx.apply(this,args);
   if(result.mode==='readwrite' && result.objectStoreNames.contains('sources')){
     const from=ms();
     result.addEventListener('complete',()=>{
       data.persistedMs??=ms();data.transactionMs??=ms()-from;
     });
   }
   return result;
 };
 window.Worker=class extends Worker{
   constructor(...args){
     super(...args);
     if(String(args[0]).includes('indexer.js'))this.addEventListener('message',({data:d})=>{
       if(d.catalog || d.packed){
         data.indexReceivedMs=ms();
         if(d.phases)data.workerPhases=d.phases;
       }
     });
   }
 };
 const observer=new MutationObserver(()=>{
   const c=document.querySelector('canvas[data-mode=frontier]');
   if(c && +c.dataset.drawnNodes>0){
     data.drawn=+c.dataset.drawnNodes;
     data.firstGraphMs??=ms();
   }
   if(data.indexReceivedMs && !document.querySelector('#loading').open &&
        !document.querySelector('#query').disabled) data.searchReadyMs??=ms();
   if(data.firstGraphMs && data.searchReadyMs)observer.disconnect();
 });
 observer.observe(document.body,{attributes:true,subtree:true,childList:true});
}"""

def working_set(pid):
    """Resident bytes for this test browser process only. No process contents."""
    if sys.platform!="win32":return None
    import ctypes as c
    from ctypes import wintypes as w
    class Counters(c.Structure):
        _fields_=[("size",w.DWORD),("faults",w.DWORD),("peak",c.c_size_t),
                  ("current",c.c_size_t),("other",c.c_size_t*6)]
    open_process=c.windll.kernel32.OpenProcess
    open_process.restype=w.HANDLE
    handle=open_process(0x1000,False,pid)
    if not handle:return None
    try:
        info=Counters()
        info.size=c.sizeof(info)
        if c.windll.psapi.GetProcessMemoryInfo(w.HANDLE(handle),c.byref(info),info.size):
            return info.current/1048576
    finally:
        c.windll.kernel32.CloseHandle(w.HANDLE(handle))


def heap(browser,page):
    session=browser.new_browser_cdp_session()
    result={"mainHeapMiB":page.evaluate("performance.memory.usedJSHeapSize/1048576"),
            "browserProcessMiB":None, "workers":[]}
    try:
        for process in session.send("SystemInfo.getProcessInfo")["processInfo"]:
            if process["type"]=="browser":
                result["browserProcessMiB"]=working_set(process["id"])
        replies={}
        def receive(event):
            message=json.loads(event["message"])
            if message.get("id")==1:replies[event["sessionId"]]=message.get("result")
        session.on("Target.receivedMessageFromTarget",receive)
        for target in session.send("Target.getTargets")["targetInfos"]:
            if target["type"]!="worker":continue
            sid=session.send("Target.attachToTarget",{"targetId":target["targetId"]})["sessionId"]
            session.send("Target.sendMessageToTarget",{"sessionId":sid,"message":json.dumps({"id":1,"method":"Runtime.getHeapUsage"})})
            for _ in range(200):
                if sid in replies:break
                page.wait_for_timeout(10)
            result["workers"].append({"script":target["url"].split("/")[-1],"heap":replies.get(sid)})
            session.send("Target.detachFromTarget",{"sessionId":sid})
    except Exception as error:
        result["unavailable"]=str(error)
    finally:
        session.detach()
    return result

with tempfile.TemporaryDirectory() as tmp, sync_playwright() as p:
    folder=Path(tmp)
    with zipfile.ZipFile(root/f"dist/ripple-web-{version}.zip") as archive:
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
        expect(page.locator("#save-state")).to_have_text("Local only",timeout=30000)
        if args.instrument:
            page.evaluate("()=>document.querySelector('#documents').addEventListener('change',"+probe+",{capture:true,once:true})")
        start=now()
        page.locator("#documents").set_input_files(str(corpus))
        page.locator(f'canvas[data-visible-count="{count}"][data-draw-ms]').wait_for()
        imported=now()-start
        extra={}
        if args.instrument:
            for _ in range(300):
                if page.evaluate("bench.firstGraphMs && bench.persistedMs && bench.indexReceivedMs && bench.searchReadyMs"):break
                page.wait_for_timeout(10)
            else:raise AssertionError(page.evaluate("bench"))
            extra=page.evaluate("bench")
            extra.update(heap(browser,page))
            extra["blockingMs"]=sum(max(0,value-50) for value in extra["longTasksMs"])
            assert extra["drawn"]>0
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
        if args.instrument:
            page.locator("#query").fill(f'title:"Note {count-1}"')
            page.locator("#query").press("Enter")
            page.locator('canvas[data-visible-count="1"]').wait_for()
            assert page.locator('#details h1').inner_text()==f"Note {count-1}"
            extra["searchVerified"]=True
            extra["sessionLongTasksMs"]=page.evaluate("bench.longTasksMs")
            page.keyboard.press("Control+s")
            expect(page.locator("#save-state")).to_have_text("Saved locally",timeout=30000)
            start=now()
            page.reload()
            page.locator('canvas[data-visible-count="1"][data-draw-ms]').wait_for()
            extra["warmReloadMs"]=now()-start
            assert page.locator("#query").input_value()==f'title:"Note {count-1}"'
        results.append(dict(nodes=count,zipToFirstDrawMs=imported,gridPickToInspectorMs=pick,modes=observations,**extra))
        page.close()
        report.write_text(json.dumps(dict(environment=f"Chromium {browser.version} headless SwiftShader, 1440x900",scope="Single run. Wall times include automation. Frontier included in import. RAF is callback cadence, not presented FPS. JS heap excludes GPU and workers. No hardware GPU measurement.",results=results),indent=2)+"\n",encoding="utf-8")
    server.shutdown()
    browser.close()

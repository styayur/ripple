"""Independent ZIP and optional public site acceptance, with synthetic files only."""
import argparse
import functools
import hashlib
import json
import platform
import tempfile
import threading
import time
import zipfile
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from playwright.sync_api import sync_playwright, expect

root = Path(__file__).resolve().parents[2]
parser = argparse.ArgumentParser()
parser.add_argument("--site")
parser.add_argument("--web", type=Path, default=root / "dist/ripple-web-0.4.1.zip")
parser.add_argument("--cycles", type=int, default=12)
parser.add_argument("--duration",type=int,default=0,help="Minimum elapsed seconds for the mixed workload")
parser.add_argument("--only-soak",action="store_true")
parser.add_argument("--output", default="continuity")
args = parser.parse_args()
if args.cycles<1 or args.duration<0:parser.error("Invalid soak limits")
out = root / "reports/browser" / args.output
out.mkdir(parents=True, exist_ok=True)
expect.set_options(timeout=20000)
checks, errors, samples, versions = [], [], [], {}
gpu = ["--enable-webgl", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"]

def passed(name):
    checks.append(name)
    print("PASS", name, flush=True)

def click(page, name):
    page.get_by_role("button", name=name, exact=True).first.click()

def canvas(page, mode, n):
    # Returning element handles during a long run can root detached canvases
    # in the browser inspector. Keep the exact selector and visibility checks
    # in the page and return only the boolean result.
    target = f'canvas[data-mode="{mode}"][data-visible-count="{n}"][data-draw-ms]'
    deadline = time.monotonic() + 45
    while time.monotonic() < deadline:
        if page.evaluate("""selector => {
            const canvas = document.querySelector(selector);
            if (!canvas || document.querySelectorAll('canvas').length !== 1) return false;
            const rect = canvas.getBoundingClientRect();
            return canvas.checkVisibility({visibilityProperty:true}) &&
                getComputedStyle(canvas).visibility === 'visible' && rect.width > 0 && rect.height > 0;
        }""", target):
            return
        page.wait_for_timeout(20)
    raise AssertionError(f"Expected one visible, drawn canvas matching {target}")

def upload(page, path, data, selector="#documents"):
    page.locator(selector).set_input_files(dict(name=path, mimeType="application/octet-stream", buffer=data))
    expect(page.locator("#loading")).not_to_be_visible()

def open_page(browser, mobile=False):
    page=browser.new_page(locale="en-US",viewport={"width":390 if mobile else 1420,"height":820},has_touch=mobile)
    page.set_default_timeout(45000)
    page.on("pageerror",lambda e:errors.append(str(e)))
    page.goto(url,timeout=90000)
    expect(page.locator("#save-state")).to_have_text("Local only")
    return page

def portable(browser):
    page=open_page(browser)
    upload(page,"legacy.json",(root/"tests/legacy-workspace.json").read_bytes(),"#backup")
    canvas(page,"frontier",1)
    expect(page.locator("#details h1")).to_have_text("旧版")
    expect(page.locator("#query")).to_have_value("title:旧版")
    click(page,"Legacy 0.3")
    with page.expect_download() as download:
        click(page,"备份工作区")
    migrated=json.loads(download.value.path().read_bytes())
    old=json.loads((root/"tests/legacy-workspace.json").read_text(encoding="utf8"))
    for key in ["sources","query","threshold","selected","mode"]:
        assert old[key]==migrated[key],key
    assert migrated["version"]==3 and migrated["cameras"]["dense"]==old["cameras"]["dense"]
    assert next(p for k,p in migrated["positions"] if k=="d-1")==old["positions"][0][1]
    page.close()
    passed("0.3.0 v2 backup in packaged app retains sources, query, selection, camera and pin")

def workflows(browser,folder):
    page=open_page(browser)
    upload(page,"start.md",b"# Journal\n#blue [[b.txt]] [[absent]]")
    canvas(page,"frontier",1)
    upload(page,"b.txt",b"[[not markdown]]")
    upload(page,"c.html",b'<title>HTML</title><script>window.leak=1</script><a href="b.txt">Plain</a>')
    canvas(page,"frontier",3)
    expect(page.locator("#counts")).to_contain_text("2 links")
    click(page,"HTML")
    click(page,"Read")
    assert not page.evaluate("window.leak")
    expect(page.locator("article .inline")).to_have_text("Plain")
    page.locator("article .inline").click()
    expect(page.locator("article")).to_contain_text("[[not markdown]]")
    page.keyboard.press("Escape")
    q=page.locator("#query")
    q.fill("+link:b.txt is:broken")
    q.press("Enter")
    canvas(page,"frontier",1)
    expect(page.locator("#details h1")).to_have_text("Journal")
    click(page,"Saved searches")
    click(page,"Save current query")
    page.keyboard.press("Escape")
    q.fill("")
    canvas(page,"frontier",3)
    page.keyboard.press("Control+s")
    expect(page.locator("#save-state")).to_have_text("Saved locally")
    page.reload()
    canvas(page,"frontier",3)
    click(page,"Saved searches")
    click(page,"+link:b.txt is:broken · 50%")
    canvas(page,"frontier",1)
    page.screenshot(path=out/"search.png")
    passed("TXT, inert HTML, link traversal, saved required filters and focus")
    q.fill("")
    canvas(page,"frontier",3)
    upload(page,"other.md",b"# Second\n#blue")
    click(page,"Graph settings")
    page.locator("summary").click()
    page.locator("details input[type=checkbox]").check()
    page.locator("select").nth(3).select_option("tag")
    click(page,"Apply")
    expect(page.locator("#counts")).to_contain_text("1 links")
    page.locator('.file[title="start.md"]').click()
    expect(page.locator("#details")).to_contain_text("Inferred")
    page.screenshot(path=out/"inference.png")
    page.keyboard.press("Control+k")
    click(page,"Export graph")
    for name,label in [("graph","JSON"),("sources","Source JSON (includes text)"),("results","Query results"),("table","Source CSV (includes text)")]:
        with page.expect_download() as download:
            click(page,label)
        (out/(name+(".csv" if name=="table" else ".json"))).write_bytes(download.value.path().read_bytes())
    graph=json.loads((out/"graph.json").read_bytes())
    assert len(graph["nodes"])==4 and all("content" not in n for n in graph["nodes"])
    assert any(r["inferred"] and not r["directed"] for r in graph["relations"])
    page.keyboard.press("Escape")
    click(page,"Import")
    with page.expect_file_chooser() as picker:
        click(page,"Import source JSON or CSV into a new workspace")
    picker.value.set_files(str(out/"table.csv"))
    canvas(page,"frontier",4)
    expect(page.locator(".workspace-name")).to_have_text("Imported")
    expect(page.locator("#counts")).to_contain_text("2 links")
    page.close()
    passed("Typed inferred connections, JSON exports and source CSV restore")

    page=browser.new_page(locale="en-US")
    page.add_init_script("Object.defineProperty(window,'showDirectoryPicker',{value:undefined})")
    page.goto(url)
    folder.mkdir()
    (folder/"first.md").write_text("# One")
    (folder/"second.md").write_text("# Two")
    for step in range(2):
        click(page,"Import")
        click(page,"Local folders")
        with page.expect_file_chooser() as picker:
            click(page,"Bind folder" if step==0 else "Reselect Local")
        picker.value.set_files(str(folder))
        canvas(page,"frontier",2-step)
        if step==0:
            (folder/"first.md").unlink()
            (folder/"second.md").write_text("# Changed")
    expect(page.locator(".file")).to_have_text("Changed")
    page.close()
    passed("Real directory input fallback, reselect, edit and deletion")

def handles(browser):
    page=browser.new_page()
    # The picker is simulated. Chromium supplies the directory handle and IndexedDB cloning.
    page.add_init_script("""window.showDirectoryPicker=async({mode})=>{
        if(mode!=='read')throw Error('Unexpected write permission');
        return (await navigator.storage.getDirectory()).getDirectoryHandle('Chosen',{create:true})
    }""")
    page.goto(url)
    def populate(text):
        page.evaluate("""async text=>{
          const dir=await showDirectoryPicker({mode:'read'});
          const writer=await (await dir.getFileHandle('test.md',{create:true})).createWritable();
          await writer.write(text);await writer.close()
        }""",text)
    populate("# Initial")
    click(page,"Import")
    click(page,"Local folders")
    click(page,"Bind folder")
    canvas(page,"frontier",1)
    click(page,"Import")
    click(page,"Local folders")
    page.locator('#popup input[type=checkbox]').check()
    page.keyboard.press("Escape")
    page.keyboard.press("Control+s")
    expect(page.locator("#save-state")).to_have_text("Saved locally")
    page.reload()
    canvas(page,"frontier",1)
    populate("# Refreshed")
    page.evaluate("window.dispatchEvent(new Event('focus'))")
    expect(page.locator(".file")).to_have_text("Refreshed")
    page.evaluate("FileSystemHandle.prototype.queryPermission=async()=>'denied';window.dispatchEvent(new Event('focus'))")
    expect(page.locator("#message")).to_contain_text("expired")
    expect(page.locator(".file")).to_have_text("Refreshed")
    page.evaluate("FileSystemHandle.prototype.queryPermission=async()=>'granted'")
    populate("# Reconnected")
    click(page,"Import")
    click(page,"Local folders")
    click(page,"Reselect Chosen")
    expect(page.locator(".file")).to_have_text("Reconnected")
    page.evaluate("""async()=>{
      const root=await showDirectoryPicker({mode:'read'});
      const sub=await root.getDirectoryHandle('Migrated',{create:true});
      const writer=await (await sub.getFileHandle('renamed.md',{create:true})).createWritable();
      await writer.write('# Reconnected');await writer.close();await root.removeEntry('test.md');
    }""")
    for _ in range(3):
        page.evaluate("window.dispatchEvent(new Event('focus'))")
        expect(page.locator('.file[title="Chosen/Migrated/renamed.md"]')).to_have_count(1)
        expect(page.locator("#loading")).not_to_be_visible()
    page.reload()
    canvas(page,"frontier",1)
    expect(page.locator('.file[title="Chosen/Migrated/renamed.md"]')).to_have_count(1)
    page.close()
    passed("Permission rebind, directory move, rename, repeated refresh and reload")
    passed("Chromium origin-private handle persistence, focus refresh and simulated denial")

def recovery(browser):
    page=open_page(browser)
    upload(page,"Safe.md",b"# Preserved")
    canvas(page,"frontier",1)
    page.evaluate("""()=>{const put=IDBObjectStore.prototype.put;
      IDBObjectStore.prototype.put=function(...a){if(this.name==='sources')throw new DOMException('Full','QuotaExceededError');return put.apply(this,a)}}""")
    upload(page,"Quota.md",b"# Overflow")
    expect(page.locator("#message")).to_contain_text("Storage full")
    page.reload()
    canvas(page,"frontier",1)
    page.evaluate("""async()=>{
        const db=await new Promise(r=>{const req=indexedDB.open('ripple-markdown');req.onsuccess=()=>r(req.result)});
        const tx=db.transaction('state','readwrite'),s=tx.objectStore('state'),q=s.openCursor();
        q.onsuccess=()=>{const c=q.result;c.update({...c.value,mode:'unreadable'})};
        await new Promise(r=>tx.oncomplete=r);db.close()
    }""")
    page.reload()
    click(page,"Recover sources in a new workspace")
    canvas(page,"frontier",1)
    expect(page.locator(".file")).to_have_text("Preserved")
    expect(page.locator(".workspace-name")).to_have_text("Recovered")
    page.close()
    passed("Injected quota failure rolls back and corrupt state permits separate source recovery")

def soak(browser,work):
    page=open_page(browser)
    archive=work/"large.zip"
    with zipfile.ZipFile(archive,"w") as z:
        for i in range(1000):
            z.writestr(f"{i}.md",f"# Item {i}\n[[{(i+1)%1000}]]")
    page.locator("#documents").set_input_files(str(archive))
    canvas(page,"frontier",1000)
    page.evaluate("""()=>{
      window.writes=[];const put=IDBObjectStore.prototype.put;
      IDBObjectStore.prototype.put=function(...args){
        if(this.name==='sources'&&Array.isArray(args[1])){
          writes.push(args[1][1]);
          if(window.failNext){window.failNext=false;this.transaction.abort();throw Error('Injected abort')}
        }
        return put.apply(this,args);
      };
    }""")
    upload(page,"0.md",b"# Updated\n[[1]]")
    writes=page.evaluate("writes")
    assert writes==[0],writes
    page.evaluate("window.failNext=true")
    upload(page,"0.md",b"# Discarded\n[[1]]")
    expect(page.locator("#message")).to_contain_text("Injected abort")
    expect(page.locator(".file",has_text="Updated")).to_have_count(1)
    page.reload()
    canvas(page,"frontier",1000)
    expect(page.locator(".file",has_text="Updated")).to_have_count(1)
    passed("Warm worker delta persists a same-topology edit at 1,000 nodes")
    page.close()
    page=open_page(browser)
    page.evaluate("""()=>{
      const active=new Map(),contexts=new Set();
      const proto=EventTarget.prototype,add=proto.addEventListener,remove=proto.removeEventListener;
      proto.addEventListener=function(name,fn,options){
        if(this===document||this===window||this instanceof HTMLCanvasElement){
          let group=active.get(this);if(!group){group=new Map();active.set(this,group)}
          let set=group.get(name);if(!set){set=new Set();group.set(name,set)}
          set.add(fn)
        }
        return add.call(this,name,fn,options)
      };
      proto.removeEventListener=function(name,fn,options){
        active.get(this)?.get(name)?.delete(fn);
        return remove.call(this,name,fn,options)
      };
      const get=HTMLCanvasElement.prototype.getContext;
      HTMLCanvasElement.prototype.getContext=function(...args){
        const context=get.apply(this,args);
        if(args[0]==='webgl2'&&context)contexts.add(context);
        return context
      };
      window.metrics=()=>{
        let stale=0,globals=0;
        for(const [el,events] of active){
          if(el instanceof HTMLCanvasElement&&el.isConnected)continue;
          for(const set of events.values()){
            if(el instanceof HTMLCanvasElement)stale+=set.size;else globals+=set.size;
          }
          if(el instanceof HTMLCanvasElement)active.delete(el)
        }
        for(const gl of contexts)if(gl.isContextLost())contexts.delete(gl);
        return {stale,globals,contexts:contexts.size,canvases:document.querySelectorAll('canvas').length};
      }
    }""")
    click(page,"Explore sample")
    canvas(page,"frontier",32)
    click(page,"Ocean atlas")
    click(page,"New workspace")
    page.locator("#popup input").fill("Loop")
    click(page,"Save")
    expect(page.locator(".workspace-name")).to_have_text("Loop")
    count=1000 if args.duration else 1
    if args.duration:
        page.locator("#documents").set_input_files(str(archive))
        canvas(page,"frontier",count)
    session=page.context.new_cdp_session(page)
    session.send("Performance.enable")
    t=time.monotonic()
    start=time.time()
    history=out/"cycles.jsonl"
    if history.exists() and args.duration:raise FileExistsError("Use a fresh soak output")
    for i in range(args.cycles):
        upload(page,"0.md",f"# Round {i}\n[[1]]".encode())
        canvas(page,"frontier",count)
        if args.duration:
            q=page.locator("#query")
            q.fill(f'title:="Round {i}"')
            canvas(page,"frontier",1)
            expect(page.locator(".file")).to_have_count(1)
            q.fill("")
            canvas(page,"frontier",count)
        for mode in ("Dense","Cluster","Galaxy","Frontier"):
            click(page,mode)
            canvas(page,mode.lower(),count)
        for previous,next_name,n in [("Loop","Ocean atlas",32),("Ocean atlas","Loop",count)]:
            click(page,previous)
            page.locator("#popup .entries button",has_text=next_name).first.click()
            canvas(page,"frontier",n)
        if args.duration:
            expect(page.locator("#counts")).to_contain_text("1000 links")
            expect(page.locator(".file",has_text=f"Round {i}")).to_have_count(1)
            # Both timestamps are checked independently by assess.py. Windows
            # can adjust UTC during a multi-hour monotonic run.
            due=(i+1)*args.duration/args.cycles
            remaining=max(t+due-time.monotonic(), start+due-time.time())
            page.wait_for_timeout(max(180,remaining*1000+(50 if i+1==args.cycles else 0)))
        else:page.wait_for_timeout(180)
        sample=page.evaluate("metrics()")
        sample.update({m["name"]:m["value"] for m in session.send("Performance.getMetrics")["metrics"]
                       if m["name"] in ["Nodes","Documents","JSEventListeners","JSHeapUsedSize","JSHeapTotalSize","TaskDuration"]})
        sample.update(cycle=i+1,attachedNodes=page.evaluate("document.querySelectorAll('*').length"),utc=time.time())
        if args.duration:
            sample["workerScripts"]=sorted(w.url.split("/")[-1] for w in page.workers)
        sample.update(seconds=time.monotonic()-t,workers=len(page.workers))
        samples.append(sample)
        if args.duration:
            with history.open("a",encoding="utf8") as log:print(json.dumps(sample),file=log)
            if i%10==0:print("cycle",i+1,sample["seconds"],flush=True)
            assert sample["workerScripts"]==["indexer.js","layout.js"]
        assert sample["workers"]==(2 if args.duration else 1) and sample["canvases"]==1 and sample["contexts"]==0 and sample["stale"]==0,sample
        assert sample["globals"]==samples[0]["globals"],sample
    assert time.monotonic()-t>=args.duration and time.time()-start>=args.duration
    (out/"lifetime.json").write_text(json.dumps(samples,indent=2))
    (out/"workload.json").write_text(json.dumps(dict(start=start,end=time.time(),nodes=count,cycles=args.cycles,
        minimumSeconds=args.duration,modeChanges=4*args.cycles,archiveHash=hashlib.sha256(args.web.read_bytes()).hexdigest())))
    page.close()
    passed(f"{args.cycles} import, render and workspace cycles, bounded workers, listeners, contexts and Canvas")

def mobile(engine):
    browser=engine.launch(headless=True)
    versions[engine.name]=browser.version
    page=open_page(browser,True)
    page.get_by_role("button",name="Explore sample").tap()
    canvas(page,"frontier",32)
    page.get_by_role("button",name="Dense",exact=True).tap()
    canvas(page,"dense",32)
    page.keyboard.press("/")
    expect(page.locator("#query")).to_be_focused()
    page.locator("#query").fill("title:=Estuaries")
    page.keyboard.press("Enter")
    expect(page.locator("#details h1")).to_have_text("Estuaries")
    assert page.evaluate("""document.documentElement.scrollWidth<=innerWidth &&
      [...document.querySelectorAll('button')].filter(b=>b.offsetWidth).every(b=>b.getAttribute('aria-label')||b.textContent.trim()) &&
      !!document.querySelector('canvas[role=img][aria-label][tabindex]')""")
    page.screenshot(path=out/f"{engine.name}-touch.png")
    page.keyboard.press("Control+s")
    expect(page.locator("#save-state")).to_have_text("Saved locally")
    page.reload()
    canvas(page,"dense",1)
    passed(engine.name+" touch viewport, keyboard, accessible names, responsive layout and reload")
    browser.close()

class Silent(SimpleHTTPRequestHandler):
    def log_message(self,*args): pass

with tempfile.TemporaryDirectory() as tmp,sync_playwright() as p:
    work=Path(tmp)
    with zipfile.ZipFile(args.web) as z:z.extractall(work/"site")
    server=ThreadingHTTPServer(("127.0.0.1",0),functools.partial(Silent,directory=str(work/"site")))
    threading.Thread(target=server.serve_forever,daemon=True).start()
    url=args.site or f"http://127.0.0.1:{server.server_port}/"
    browser=p.chromium.launch(headless=True,args=gpu)
    versions["chromium"]=browser.version
    if not args.only_soak:
        portable(browser)
        workflows(browser,work/"Local")
        profile=p.chromium.launch_persistent_context(str(work/"handle-profile"),channel="chromium",headless=True,args=gpu,locale="en-US")
        handles(profile)
        profile.close()
        recovery(browser)
    soak(browser,work)
    browser.close()
    if not args.only_soak:
        for engine in [p.chromium,p.firefox,p.webkit]:mobile(engine)
    server.shutdown()
    assert not errors,errors
    (out/"checks.json").write_text(json.dumps(dict(checks=checks,browsers=versions,os=platform.system(),site=args.site or "loopback",cycles=args.cycles,seconds=samples[-1]["seconds"]),indent=2)+"\n")

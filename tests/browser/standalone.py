"""Black-box checks against packaged assets only. No test hooks in the product."""
import argparse
import functools
import hashlib
import io
import json
import platform
import tempfile
import threading
import zipfile
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from playwright.sync_api import sync_playwright, expect

root = Path(__file__).resolve().parents[2]
parser = argparse.ArgumentParser()
parser.add_argument("--site")
parser.add_argument("--web", type=Path, default=root/"dist/ripple-web-0.4.1.zip")
parser.add_argument("--chrome", type=Path, default=root/"dist/ripple-chrome-0.4.1.zip")
parser.add_argument("--extra", action="store_true")
parser.add_argument("--output", default="standalone")
options = parser.parse_args()
out = root/"reports"/"browser"/options.output
out.mkdir(parents=True, exist_ok=True)
checks, errors, browsers = [], [], {}
gpu = ["--enable-webgl", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"]
expect.set_options(timeout=15000)

def passed(test):
    checks.append(test)
    print("PASS",test,flush=True)

def click(page, name):
    page.get_by_role("button", name=name, exact=True).first.click()

def fresh(page, url):
    page.set_default_timeout(20000)
    page.on("pageerror", lambda error: errors.append(str(error)))
    page.on("console",lambda m: errors.append(m.text) if m.type=="error" and "Content Security Policy" in m.text else None)
    page.goto(url,wait_until="domcontentloaded",timeout=60000)
    expect(page.locator("#save-state")).to_have_text("Local only")

def canvas(page, mode, n):
    selector=f'canvas[data-mode="{mode}"][data-visible-count="{n}"][data-draw-ms]'
    page.locator(selector).wait_for(timeout=90000)
    assert page.locator("canvas").count()==1

def upload(page, name, content, selector="#documents"):
    page.locator(selector).set_input_files({"name":name,"mimeType":"application/octet-stream","buffer":content})
    expect(page.locator("#loading")).not_to_be_visible()

def check_size(page):
    assert page.evaluate("document.documentElement.scrollWidth<=innerWidth && document.querySelector('header').scrollWidth<=innerWidth")

def save(page):
    page.keyboard.press("Control+s")
    expect(page.locator("#save-state")).to_have_text("Saved locally")
    page.wait_for_timeout(350)

def main_flow(page,label):
    click(page,"Explore sample")
    canvas(page,"frontier",32)
    expect(page.locator(".file")).to_have_count(32)
    page.wait_for_timeout(1800)
    click(page,"Fit graph")
    click(page,"Reef ecology")
    click(page,"Pin")
    click(page,"Fit graph")
    expect(page.get_by_role("button",name="Unpin",exact=True)).to_be_visible()
    page.locator("#message").wait_for(state="hidden")
    check_size(page)
    page.screenshot(path=out/f"{label}-light.png")
    passed(label+" · offline sample, selection, pin and fit")
    click(page,"Read")
    expect(page.locator("article")).to_contain_text("Related observations")
    page.locator("article .inline").first.click()
    expect(page.locator("#details h1").first).not_to_have_text("Reef ecology")
    page.keyboard.press("Escape")
    page.locator(".file").first.click()
    page.locator(".file").nth(10).click(modifiers=["Control"])
    click(page,"Shortest path")
    assert page.locator("#details>button").count()>=3
    passed(label+" · safe reader, inline navigation, multiple selection and path")
    page.keyboard.press("/")
    q=page.locator("#query")
    expect(q).to_be_focused()
    q.fill("tag:coast")
    canvas(page,"frontier",8)
    page.locator("input[type=range]").fill("65")
    expect(page.locator("output")).to_have_text("65%")
    q.fill('"broken')
    expect(page.locator("#message")).to_contain_text("quoted")
    canvas(page,"frontier",8)
    q.fill("title:Estuaries")
    q.press("Enter")
    canvas(page,"frontier",1)
    expect(page.locator("#details")).to_contain_text("100.0%")
    q.fill("")
    canvas(page,"frontier",32)
    passed(label+" · Unicode-capable search, strict filter, rollback and keyboard")
    for mode in ("Dense","Cluster","Galaxy","Frontier"):
        click(page,mode)
        canvas(page,mode.lower(),32)
        expect(page.locator("#details h1")).to_have_text("Estuaries")
        if mode=="Galaxy":
            assert page.locator("canvas").get_attribute("data-rendering")=="webgl-3d"
            page.screenshot(path=out/f"{label}-galaxy.png")
            page.evaluate("document.querySelector('canvas').getContext('webgl2').getExtension('WEBGL_lose_context').loseContext()")
            expect(page.locator("#message")).to_contain_text("lost")
    passed(label+" · four modes, shared selection, WebGL context loss and recovery")
    click(page,"Graph settings")
    page.locator("select").nth(0).select_option("dark")
    click(page,"Apply")
    click(page,"Fit graph")
    page.wait_for_timeout(250)
    page.screenshot(path=out/f"{label}-dark.png")
    click(page,"Dense")
    click(page,"Zoom in")
    save(page)
    page.reload()
    canvas(page,"dense",32)
    expect(page.locator("html")).to_have_attribute("data-theme","dark")
    click(page,"Frontier")
    page.locator(".file",has_text="Reef ecology").click()
    expect(page.get_by_role("button",name="Unpin",exact=True)).to_be_visible()
    passed(label+" · reload restores theme, mode, pin and workspace")
    page.keyboard.press("Control+k")
    click(page,"Back up workspace")
    # A second explicit download tests the same command through the workspace menu.
    click(page,"Ocean atlas")
    with page.expect_download() as download:
        click(page,"Back up workspace")
    page.keyboard.press("Escape")
    backup=download.value.path().read_bytes()
    data=json.loads(backup)
    assert data["version"]==3 and data["bindings"]==[] and data["saved"]==[] and len(data["sources"])==32 and data["cameras"]["dense"]["zoom"]>0
    assert "index" not in data and "snapshot" not in data
    click(page,"Ocean atlas")
    click(page,"New workspace")
    page.locator("#popup input").fill("Field notes")
    click(page,"Save")
    expect(page.locator(".workspace-name")).to_have_text("Field notes")
    expect(page.locator("#loading")).not_to_be_visible()
    files=[{"name":name,"mimeType":"text/markdown","buffer":body.encode()} for name,body in [
        ("山.md","# 山\n[[River]] <img src='https://example.invalid/a' onerror='alert(1)'>"),
        ("River.md","# River\n[山](山.md)")]]
    page.locator("#documents").set_input_files(files)
    canvas(page,"frontier",2)
    expect(page.locator("#counts")).to_contain_text("2 links")
    click(page,"山")
    click(page,"Read")
    expect(page.locator("article")).to_contain_text("<img")
    assert page.locator("article img,article script").count()==0
    page.locator("#documents").set_input_files(files)
    expect(page.locator("#message")).to_contain_text("Already imported")
    upload(page,"River.md",b"# Lake")
    expect(page.locator(".file",has_text="Lake")).to_have_count(1)
    passed(label+" · multi-file, Chinese path, inert HTML, duplicate and incremental update")
    upload(page,"invalid.json",b'{"format":"ripple","name":"bad","version":18}',"#backup")
    expect(page.locator("#message")).to_contain_text("Invalid")
    canvas(page,"frontier",2)
    upload(page,"workspace.json",backup,"#backup")
    canvas(page,"frontier",32)
    click(page,"Ocean atlas")
    page.locator("#popup .entries button",has_text="Field notes").click()
    canvas(page,"frontier",2)
    passed(label+" · backup, failed migration rollback and workspace switching")
    click(page,"Field notes")
    click(page,"Delete workspace")
    click(page,"Delete")
    expect(page.locator("#counts")).to_contain_text("0 / 0")
    values=page.evaluate("""async()=>{const db=await new Promise(r=>{const q=indexedDB.open('ripple-markdown');q.onsuccess=()=>r(q.result)});
        return Promise.all(['sources','state','list'].map(s=>new Promise(r=>{const q=db.transaction(s).objectStore(s).getAll();q.onsuccess=()=>r(q.result)})))}""")
    assert "Field notes" not in json.dumps(values) and "River.md" not in json.dumps(values)
    passed(label+" · deletion removes source, index and metadata")

def web_faults(page, work):
    archive=io.BytesIO()
    with zipfile.ZipFile(archive,"w",compression=zipfile.ZIP_DEFLATED) as z:
        z.writestr("目录/回声.md","# Echo\n\n[[Rock]]")
        z.writestr("Rock.md","# Rock")
    upload(page,"a.zip",archive.getvalue())
    canvas(page,"frontier",2)
    upload(page,"bad.zip",b"bad")
    expect(page.locator("#message")).to_contain_text("ZIP")
    upload(page,"bad.md",b"\xff\xfe")
    expect(page.locator("#message")).to_contain_text("Error")
    canvas(page,"frontier",2)
    folder=work/"中文";(folder/"sub").mkdir(parents=True)
    (folder/"sub"/"a.md").write_text("# Folder",encoding="utf-8")
    page.locator("#folder").set_input_files(str(folder))
    canvas(page,"frontier",3)
    assert "中文/sub/a.md" in page.locator(".file").evaluate_all("els=>els.map(e=>e.title)")
    page.evaluate("""()=>{const data=new DataTransfer();data.items.add(new File(['# Dropped'],'Dropped.md'));window.dispatchEvent(new DragEvent('drop',{dataTransfer:data}))}""")
    canvas(page,"frontier",4)
    passed("Web · ZIP, corrupt ZIP, invalid UTF-8, recursive folder, drop")
    page.evaluate("""()=>{window.savedPut=IDBObjectStore.prototype.put;IDBObjectStore.prototype.put=function(...a){const r=window.savedPut.apply(this,a);if(this.name==='sources')this.transaction.abort();return r}}""")
    upload(page,"extra.md",b"# Uncommitted")
    expect(page.locator("#message")).to_be_visible()
    page.reload()
    canvas(page,"frontier",4)
    passed("Web · aborted IndexedDB transaction leaves previous documents")
    page.evaluate("""()=>{window.OriginalWorker=Worker; window.Worker=class extends Worker{constructor(url){super(url);setTimeout(()=>this.dispatchEvent(new ErrorEvent('error',{cancelable:true})),0)}}}""")
    upload(page,"crash.md",b"# Not committed")
    expect(page.locator("#message")).to_contain_text("worker")
    canvas(page,"frontier",4)
    click(page,"Dense")
    click(page,"Frontier")
    expect(page.locator("#message")).to_contain_text("Force worker")
    page.evaluate("()=>{window.Worker=window.OriginalWorker}")
    for i in range(8):
        click(page,"Cluster")
        click(page,"Frontier")
    page.wait_for_timeout(500)
    assert len(page.workers)==1
    passed("Web · worker error, transactional recovery and repeated teardown")
    page.evaluate("""()=>{window.Worker=class extends window.OriginalWorker{postMessage(){}}}""")
    page.locator("#documents").set_input_files({"name":"wait.md","mimeType":"text/plain","buffer":b"hold"})
    click(page,"Cancel")
    canvas(page,"frontier",4)
    page.evaluate("()=>{window.Worker=window.OriginalWorker}")
    passed("Web · cancel with work outstanding")
    page.set_viewport_size({"width":390,"height":790})
    click(page,"Graph settings")
    page.locator("select").nth(1).select_option("zh")
    click(page,"Apply")
    check_size(page)
    page.screenshot(path=out/"web-narrow.png")
    expect(page.locator("html")).to_have_attribute("lang","zh-CN")
    passed("Web · narrow Chinese UI")
    page.evaluate("navigator.serviceWorker.ready.then(()=>true)")
    page.context.set_offline(True)
    page.reload()
    canvas(page,"frontier",4)
    click(page,"My notes")
    page.locator("#popup .entries button",has_text="Ocean atlas").first.click()
    canvas(page,"frontier",32)
    passed("Web · offline reload and second workspace from IndexedDB")
    page.context.set_offline(False)

def extension(p, work):
    ext=work/"extension"
    with zipfile.ZipFile(options.chrome) as archive:
        archive.extractall(ext)
    def launch():
        return p.chromium.launch_persistent_context(str(work/"profile"),headless=True,channel="chromium",
            args=gpu+[f"--disable-extensions-except={ext}",f"--load-extension={ext}"],
            locale="en-US",viewport={"width":1420,"height":900})
    ctx=launch()
    sw=ctx.service_workers[0] if ctx.service_workers else ctx.wait_for_event("serviceworker",timeout=30000)
    assert sw.url.startswith("chrome-extension://") and sw.url.endswith("/background.js")
    base=sw.url.rsplit("/",1)[0]+"/"
    page=ctx.new_page()
    fresh(page,base+"index.html")
    assert page.evaluate("chrome.runtime.getManifest().manifest_version")==3
    assert page.evaluate("chrome.runtime.getManifest().permissions")==["sidePanel"]
    passed("MV3 · installed archive, dedicated page and background worker")
    main_flow(page,"MV3")
    click(page,"Explore sample")
    canvas(page,"frontier",32)
    save(page)
    panel=ctx.new_page()
    panel.goto(base+"panel.html")
    panel.locator("#lookup").fill("reef ecology")
    expect(panel.locator("a")).to_have_count(1)
    assert panel.evaluate("chrome.sidePanel.getOptions({}).then(o=>o.path)")=="panel.html"
    passed("MV3 · registered side panel searches active workspace")
    cdp=ctx.new_cdp_session(panel)
    versions=[]
    cdp.on("ServiceWorker.workerVersionUpdated",lambda e:versions.extend(e["versions"]))
    cdp.send("ServiceWorker.enable")
    panel.wait_for_timeout(500)
    version=next(v for v in reversed(versions) if v["scriptURL"]==sw.url)
    cdp.send("ServiceWorker.stopWorker",{"versionId":version["versionId"]})
    for _ in range(100):
        if any(v["runningStatus"]=="stopped" and v["scriptURL"]==sw.url for v in versions):break
        panel.wait_for_timeout(50)
    assert any(v["runningStatus"]=="stopped" and v["scriptURL"]==sw.url for v in versions)
    with ctx.expect_page() as new_tab:
        click(panel,"Open workspace")
    reopened=new_tab.value
    canvas(reopened,"frontier",32)
    assert reopened.url==base+"index.html"
    passed("MV3 · stopped service worker wakes on panel message and opens tab")
    ctx.close()
    ctx=launch()
    page=ctx.new_page()
    page.goto(base+"index.html")
    canvas(page,"frontier",32)
    passed("MV3 · cold browser restart with same persistent profile")
    browsers["extension"]=page.evaluate("navigator.userAgent")
    ctx.close()

class Silent(SimpleHTTPRequestHandler):
    def log_message(self,*args): pass

with tempfile.TemporaryDirectory() as tmp, sync_playwright() as p:
    work=Path(tmp)
    with zipfile.ZipFile(options.web) as archive:
        archive.extractall(work/"ripple")
    server=ThreadingHTTPServer(("127.0.0.1",0),functools.partial(Silent,directory=tmp))
    threading.Thread(target=server.serve_forever,daemon=True).start()
    url=options.site or f"http://127.0.0.1:{server.server_port}/ripple/"
    browser=p.chromium.launch(args=gpu,headless=True)
    browsers["web"]=browser.version
    page=browser.new_page(locale="en-US",viewport={"width":1440,"height":900},device_scale_factor=1.5)
    requests=[]
    page.on("request",lambda req:requests.append(req.url))
    fresh(page,url)
    main_flow(page,"Web")
    web_faults(page,work)
    assert all(req.startswith(url) or req.startswith("blob:") for req in requests)
    assert not errors, errors
    browser.close()
    extension(p,work)
    if options.extra:
        browser=p.firefox.launch(headless=True)
        page=browser.new_page(locale="en-US")
        fresh(page,url)
        click(page,"Explore sample")
        canvas(page,"frontier",32)
        click(page,"Dense")
        save(page)
        page.reload()
        canvas(page,"dense",32)
        browsers["firefox"]=browser.version
        passed("Firefox · sample, Canvas, reload")
        browser.close()
    server.shutdown()
    assert not errors,errors
    result={"environment":platform.system(),"browsers":browsers,"site":options.site or "loopback","passed":len(checks),"checks":checks,"chromeSha256":hashlib.sha256(options.chrome.read_bytes()).hexdigest()}
    if not options.site:result["webSha256"]=hashlib.sha256(options.web.read_bytes()).hexdigest()
    (out/"checks.json").write_text(json.dumps(result,indent=2)+"\n",encoding="utf-8")

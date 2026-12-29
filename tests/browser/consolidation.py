"""Independent failure and migration checks against a built Web ZIP or Pages."""
import argparse
import functools
import hashlib
import io
import json
import tempfile
import threading
import zipfile
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from playwright.sync_api import sync_playwright, expect

root=Path(__file__).resolve().parents[2]
parser=argparse.ArgumentParser()
parser.add_argument("--web",type=Path,default=root/"dist/ripple-web-0.4.1.zip")
parser.add_argument("--site")
parser.add_argument("--output",default="consolidation")
args=parser.parse_args()
out=root/"reports/browser"/args.output
out.mkdir(parents=True,exist_ok=True)
expect.set_options(timeout=30000)
checks=[]
errors=[]


def passed(name):
    checks.append(name)
    print("PASS",name,flush=True)


def click(page,name):
    page.get_by_role("button",name=name,exact=True).first.click()


def canvas(page,mode,n):
    page.locator(f'canvas[data-mode="{mode}"][data-visible-count="{n}"][data-draw-ms]').wait_for()
    expect(page.locator("canvas")).to_have_count(1)


def upload(page,name,data,selector="#documents"):
    page.locator(selector).set_input_files(dict(name=name,mimeType="application/octet-stream",buffer=data))
    expect(page.locator("#loading")).not_to_be_visible()


def new_page(browser):
    page=browser.new_page(locale="en-US",viewport={"width":1440,"height":900})
    page.on("pageerror",lambda error:errors.append(str(error)))
    page.set_default_timeout(90000)
    return page


def migration(browser):
    page=new_page(browser)
    page.goto(site+"mark.svg")
    legacy=json.loads((root/"tests/legacy-workspace.json").read_bytes())
    legacy["revision"]=5
    # Fresh isolated origin. Preload a v2 record exactly as the older store split it.
    page.evaluate("""async w=>{
      const db=await new Promise((resolve,reject)=>{
        const q=indexedDB.open("ripple-markdown",2);
        q.onupgradeneeded=()=>{for(const key of ['sources','handles','list','state','active'])q.result.createObjectStore(key)};
        q.onsuccess=()=>resolve(q.result);q.onerror=()=>reject(q.error);
      });
      const {sources,...state}=w;
      const tx=db.transaction(['list','sources','state','active'],'readwrite');
      tx.objectStore("sources").put(sources,w.id);
      tx.objectStore("state").put(state,w.id);
      tx.objectStore("active").put(w.id,'id');
      tx.objectStore("list").put({id:w.id,name:w.name,revision:w.revision},w.id);
      await new Promise((resolve,reject)=>{tx.oncomplete=resolve;tx.onabort=reject});
      db.close();
    }""",legacy)
    page.goto(site)
    canvas(page,"frontier",1)
    expect(page.locator("#details h1")).to_have_text("旧版")
    expect(page.locator("#query")).to_have_value("title:旧版")
    for _ in range(3):
        page.reload()
        canvas(page,"frontier",1)
        expect(page.locator("#details h1")).to_have_text("旧版")
    click(page,"Legacy 0.3")
    with page.expect_download() as download:
        click(page,"备份工作区")
    result=json.loads(download.value.path().read_bytes())
    for key in ["sources","query","selected","threshold","mode"]:
        assert result[key]==legacy[key]
    assert result["version"]==3
    page.close()
    passed("Upgrade existing IndexedDB v2, reopen three times and verify the portable sources and selection")


def recover_backup(browser):
    page=new_page(browser)
    page.goto(site)
    expect(page.locator("#save-state")).to_have_text("Local only")
    upload(page,"keep.md",b"# Keep")
    canvas(page,"frontier",1)
    damaged=json.loads((root/"tests/legacy-workspace.json").read_bytes())
    damaged["mode"]="damaged"
    upload(page,"damaged.json",json.dumps(damaged).encode(),"#backup")
    canvas(page,"frontier",1)
    click(page,"Recover sources in a new workspace")
    canvas(page,"frontier",2)
    expect(page.locator(".workspace-name")).to_have_text("Recovered")
    click(page,"Recovered")
    with page.expect_download() as download:
        click(page,"Back up workspace")
    saved=json.loads(download.value.path().read_bytes())
    assert saved["sources"]==damaged["sources"] and saved["id"]!=damaged["id"]
    assert not saved["bindings"] and not saved["selected"] and saved["query"]==""
    page.keyboard.press("Escape")
    damaged["sources"][0]["path"]="../bad.md"
    upload(page,"unsafe.json",json.dumps(damaged).encode(),"#backup")
    expect(page.locator("#message")).to_be_visible()
    expect(page.get_by_role("button",name="Recover sources in a new workspace")).to_have_count(0)
    click(page,"Recovered")
    page.locator("#popup .entries button",has_text="My notes").click()
    canvas(page,"frontier",1)
    expect(page.locator(".file")).to_have_text("Keep")
    page.close()
    passed("Damaged backup recovers only validated sources with consent, unsafe path fails, prior workspace preserved")


def interruption(browser):
    page=new_page(browser)
    # Inject a real terminate plus a host error event, and a suspended job for cancellation.
    page.add_init_script("""window.Worker=class extends Worker{
      constructor(url,...rest){super(url,...rest);this.index=String(url).includes('indexer.js')}
      postMessage(...a){
        if(this.index && window.fault){
          const mode=fault;window.fault='';
          if(mode==='exit'){
            this.terminate();
            setTimeout(()=>this.dispatchEvent(new ErrorEvent('error',{cancelable:true})),0);
          }
          return;
        }
        super.postMessage(...a)
      }
    }""")
    page.goto(site)
    expect(page.locator("#save-state")).to_have_text("Local only")
    archive=io.BytesIO()
    with zipfile.ZipFile(archive,"w",compression=zipfile.ZIP_DEFLATED) as z:
        for i in range(1000):
            z.writestr(f"{i}.md",f"# File {i}\n[[{(i+1)%1000}]]")
    upload(page,"test.zip",archive.getvalue())
    canvas(page,"frontier",1000)
    page.evaluate("window.fault='exit'")
    upload(page,"0.md",b"# Interrupted")
    expect(page.locator("#message")).to_contain_text("Index worker unavailable")
    upload(page,"0.md",b"# File 0\n[[1]]")
    expect(page.locator("#message")).to_contain_text("Already imported")
    upload(page,"0.md",b"# Committed\n[[1]]")
    expect(page.locator('.file[title="0.md"]')).to_have_text("Committed")
    page.evaluate("window.fault='hold'")
    page.locator("#documents").set_input_files(dict(name='0.md',mimeType='text/plain',buffer=b'# Aborted'))
    click(page,"Cancel")
    expect(page.locator("#loading")).not_to_be_visible()
    page.reload()
    canvas(page,"frontier",1000)
    expect(page.locator('.file[title="0.md"]')).to_have_text("Committed")
    expect(page.locator('#counts')).to_contain_text("1000 links")
    passed("Terminated retained worker, identical retry, edit, cancel and cold reload preserve a 1,000-edge ring")
    page.evaluate("""()=>{
      const original=IDBObjectStore.prototype.put;
      IDBObjectStore.prototype.put=function(value,key){
        if(this.name==='sources' && Array.isArray(key) && key[1]===1)
          throw new DOMException("Full","QuotaExceededError");
        return original.apply(this,arguments);
      }
    }""")
    page.locator("#documents").set_input_files([dict(name=f"{i}.md",mimeType="text/plain",buffer=b"# Partial") for i in [0,950]])
    expect(page.locator("#message")).to_contain_text("Storage full")
    page.reload()
    canvas(page,"frontier",1000)
    expect(page.locator('.file[title="0.md"]')).to_have_text("Committed")
    expect(page.locator('#counts')).to_contain_text("1000 links")
    passed("Second-batch quota fault rolls back the first batch, metadata and graph")
    page.close()


def release_fault(browser):
    page=new_page(browser)
    page.goto(site)
    click(page,"Explore sample")
    canvas(page,"frontier",32)
    page.evaluate("""()=>{
      const get=WebGL2RenderingContext.prototype.getExtension;
      WebGL2RenderingContext.prototype.getExtension=function(name){
        const ext=get.call(this,name);
        if(ext&&name==='WEBGL_lose_context'){
          window.releaseFixture=()=>ext.loseContext();
          return {loseContext(){window.failedRelease=true;throw Error('Injected release failure')}}
        }
        return ext
      }
    }""")
    click(page,"Galaxy")
    canvas(page,"galaxy",32)
    click(page,"Dense")
    canvas(page,"dense",32)
    assert page.evaluate("window.failedRelease")
    expect(page.locator("#message")).to_contain_text("release failed")
    page.evaluate("window.releaseFixture()")
    page.locator("#query").fill("title:=Estuaries")
    canvas(page,"dense",1)
    page.close()
    passed("Injected WebGL release failure is reported and 2D search still works")


class Silent(SimpleHTTPRequestHandler):
    def log_message(self,*args):pass


with tempfile.TemporaryDirectory() as tmp,sync_playwright() as p:
    with zipfile.ZipFile(args.web) as archive:
        archive.extractall(tmp)
    server=ThreadingHTTPServer(("127.0.0.1",0),functools.partial(Silent,directory=tmp))
    threading.Thread(target=server.serve_forever,daemon=True).start()
    site=args.site or f"http://127.0.0.1:{server.server_port}/"
    browser=p.chromium.launch(args=["--enable-webgl","--use-angle=swiftshader","--enable-unsafe-swiftshader"])
    migration(browser)
    interruption(browser)
    release_fault(browser)
    recover_backup(browser)
    assert not errors,errors
    (out/"checks.json").write_text(json.dumps(dict(site=args.site or "loopback",browser=browser.version,
        archiveSha256=hashlib.sha256(args.web.read_bytes()).hexdigest(),checks=checks),indent=2)+"\n")
    browser.close()
    server.shutdown()

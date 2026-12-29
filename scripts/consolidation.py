"""Run identical benchmark drivers against isolated, built checkouts. No overwrites."""
import argparse
import hashlib
import json
import math
import platform
import shutil
import statistics
import subprocess
import sys
import time
from collections import defaultdict
from pathlib import Path

here = Path(__file__).resolve().parent
sizes = [1000, 10000, 50000]
modes = ["frontier", "dense", "cluster", "galaxy"]


def execute(cmd, folder, log):
    with log.open("x", encoding="utf8") as stream:
        print(folder.name, log.name, flush=True)
        subprocess.run(cmd, cwd=folder, stdout=stream, stderr=subprocess.STDOUT, check=True)


def observe(folder, out, tasks, rounds, edits, structural):
    folder, out = folder.resolve(), out.resolve()
    package = json.loads((folder / "package.json").read_bytes())
    version = package["version"]
    out.mkdir(parents=True, exist_ok=True)
    def output(*args):
        return subprocess.check_output(args, cwd=folder, text=True).strip()
    def digest(file):
        return hashlib.sha256(file.read_bytes()).hexdigest()
    def write(name, data):
        with (out / name).open("x", encoding="utf8") as stream:
            json.dump(data, stream, indent=2)
    inputs = {file.relative_to(folder).as_posix(): digest(file)
              for file in (folder / "src").rglob("*") if file.is_file()}
    identity = dict(version=version, commit=output("git","rev-parse","HEAD"),
                    inputs=inputs, lock=digest(folder / "package-lock.json"),
                    system=platform.platform(), processor=platform.processor(),
                    node=output("node","-v"), python=platform.python_version(),
                    tasks=tasks, rounds=rounds, edits=edits, structural=structural, start=time.time())
    write("environment.json", identity)
    if "updates" in tasks:
        for size in sizes:
            raw = out / f"updates-{size}.jsonl"
            assert not raw.exists()
            execute(["node","--import","tsx",str(here/"updates.mjs"),str(raw),
                     str(size),str(edits),str(structural)],folder,out/f"updates-{size}.log")
    for i in range(rounds):
        for name in tasks:
            if name=="updates":
                continue
            file=out/f"{name}-{i+1}.json"
            if name in ("render","standalone"):
                cmd=[sys.executable,str(here/(name+"-benchmark.py")),"--root",str(folder),"--report",str(file)]
                if name=="render":
                    cmd+=["--size",*map(str,sizes)]
                else:
                    cmd+=["--instrument"]
            else:
                # The historical documents workload includes retained catalogs and the edge assertion.
                script="documents-benchmark.ts" if name=="documents" else "benchmark.ts"
                assert digest(folder/"scripts"/script)==digest(here/script),script
                cmd=["node","--import","tsx","scripts/"+script]
            yield
            execute(cmd, folder, file.with_suffix(".log"))
            if name in ("documents","core"):
                shutil.copyfile(folder/"reports"/("documents.json" if name=="documents" else "benchmark.json"),file)
    assert all(digest(folder/name)==value for name,value in inputs.items()), "Sources changed mid-run"
    write("complete.json",dict(end=time.time()))
    summarize(out)


def summarize(out):
    env=json.loads((out/"environment.json").read_bytes())
    assert (out/"complete.json").exists()
    values=defaultdict(list)
    def metrics(prefix,data):
        for k,v in data.items():
            if k.endswith(("Ms","MiB")) and v is not None:
                values[f"{prefix}/{k}"].extend(v if isinstance(v,list) else [v])
    for name in env["tasks"]:
        if name=="updates":
            for size in sizes:
                rows=[json.loads(line) for line in (out/f"updates-{size}.jsonl").read_bytes().splitlines()]
                assert rows[-1]["complete"] and rows[-1]["size"]==size
                for row in rows:
                    if "stage" in row:
                        values[f"{name}/{size}/{row['stage']}Ms"].append(row["ms"])
                for op in ["edit","queryMiss","queryHit","rename","relation","delete","unchanged"]:
                    assert len(values[f"{name}/{size}/{op}Ms"]) == env["edits" if op in ("edit","queryMiss","queryHit") else "structural"]
            continue
        for i in range(env["rounds"]):
            data=json.loads((out/f"{name}-{i+1}.json").read_bytes())
            rows=data.get("observations",data.get("results"))
            seen=set()
            for row in rows:
                size=row.get("nodes",row.get("size"))
                prefix=f"{name}/{size}"
                if name=="render":
                    assert row["edges"]==2*size
                    prefix+="/"+row["mode"]
                if name=="documents" and size>=1000:
                    assert row["edges"]==size*3.8
                if name=="standalone":
                    assert row["drawn"]>0 and [m["mode"] for m in row["modes"]]==modes
                assert prefix not in seen
                seen.add(prefix)
                metrics(prefix,row)
                if "workerPhases" in row:metrics(prefix+"/worker",row["workerPhases"])
                for mode in row.get("modes",[]):
                    metrics(prefix+"/"+mode["mode"],mode)
            for size in sizes:
                for suffix in (["/"+m for m in modes] if name=="render" else [""]):
                    assert f"{name}/{size}"+suffix in seen
    def stats(seq):
        assert seq and all(math.isfinite(v) for v in seq)
        ordered=sorted(seq)
        def percentile(p):
            return ordered[math.ceil(p*len(seq))-1]
        return dict(n=len(seq),median=statistics.median(seq),p95=percentile(.95),p99=percentile(.99),maximum=max(seq))
    result={k:stats(v) for k,v in sorted(values.items())}
    (out/"summary.json").write_text(json.dumps(result,indent=2)+"\n",encoding="utf8")
    for key,stat in result.items():
        if "/50000/" in key and key.endswith(("editMs","oneEditMs","heapDeltaMiB","zipToFirstDrawMs","modeInitializationWallMs")):
            print(key,stat)


if __name__=="__main__":
    parser=argparse.ArgumentParser()
    parser.add_argument("folder",type=Path)
    parser.add_argument("out",type=Path)
    parser.add_argument("--compare",type=Path,nargs="+",help="Rotate these additional checkouts with the first, one job at a time")
    parser.add_argument("--tasks",nargs="+",choices=["core","updates","documents","render","standalone"],
                        default=["core","updates","documents","render","standalone"])
    parser.add_argument("--rounds",type=int,default=5)
    parser.add_argument("--edits",type=int,default=100)
    parser.add_argument("--structural",type=int,default=10)
    parser.add_argument("--summarize",action="store_true")
    a=parser.parse_args()
    if a.summarize:
        summarize(a.out)
    else:
        assert min(a.edits,a.rounds,a.structural)>0
        roots=[a.folder,*(a.compare or [])]
        jobs=[]
        for root in roots:
            folder=a.out/json.loads((root/"package.json").read_bytes())["version"] if a.compare else a.out
            jobs.append(observe(root,folder,a.tasks,a.rounds,a.edits,a.structural))
        # Serial, balanced order. No timing overlaps between measured versions.
        for job in jobs:next(job,None)
        for step in range(a.rounds*len([k for k in a.tasks if k!="updates"])):
            first=step%len(jobs)
            for job in jobs[first:]+jobs[:first]:next(job,None)

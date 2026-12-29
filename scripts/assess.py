"""Independently verify the raw Consolidation comparisons. Do not trust saved aggregates."""
import argparse
import hashlib
import json
import math
import random
import statistics
from pathlib import Path

sizes = (1000, 10000, 50000)
modes = ("frontier", "dense", "cluster", "galaxy")
versions = ("0.3.0", "0.4.0", "0.4.1")


def load(path):
    return json.loads(path.read_bytes())


def rows(path):
    return [json.loads(line) for line in path.read_bytes().splitlines()]


def stats(values):
    ordered = sorted(values)
    assert ordered and all(math.isfinite(v) and v >= 0 for v in ordered)
    n = len(ordered)
    return dict(n=n, median=statistics.median(ordered), p95=ordered[math.ceil(0.95*n)-1],
                p99=ordered[math.ceil(0.99*n)-1], maximum=ordered[-1])


def compare(a, b):
    # Resample whole rounds, including slow runs. The interval is descriptive:
    # runs on one machine are not independent population samples.
    assert len(a) == len(b)
    rng = random.Random(41)
    differences = []
    for _ in range(5000):
        indices = rng.choices(range(len(a)), k=len(a))
        differences.append(statistics.median(b[i] for i in indices) -
                           statistics.median(a[i] for i in indices))
    differences.sort()
    return dict(reference=stats(a), candidate=stats(b),
                medianChangePercent=100*(statistics.median(b)/statistics.median(a)-1),
                p95ChangePercent=100*(stats(b)["p95"]/stats(a)["p95"]-1),
                pairedMedianChangeInterval=[differences[124], differences[4874]])


def assess(root):
    identities = {}
    series = {}
    platform = set()
    release = {}
    inputs = {}
    for kind in ("updates", "legacy", "mock", "web"):
        task = dict(updates="updates", legacy="documents", mock="render", web="standalone")[kind]
        for v in (("0.2.0",) if kind == "mock" else ()) + versions:
            folder = root/kind/v
            env = load(folder/"environment.json")
            assert v == env["version"] and task in env["tasks"]
            assert load(folder/"complete.json")["end"] > env["start"]
            platform.add(tuple(env[key] for key in ("system","processor","node","python")))
            identities[kind+"/"+v] = env["commit"]
            if v != "0.4.1":
                assert release.setdefault(v, env["commit"]) == env["commit"]
            else:
                for key, value in env["inputs"].items():
                    if key.startswith("src/documents/") and key.endswith("worker.ts"):
                        continue
                    if key.startswith(("src/core/", "src/documents/")) and key != "src/core/semantic.ts":
                        assert inputs.setdefault(key,value) == value, key
            saved = load(folder/"summary.json")
            def put(key, sample, phase, extra=False):
                assert len(sample) >= (100 if kind in ("legacy","updates") else 10)
                if not extra:
                    assert stats(sample) == saved[task+"/"+key+"/"+phase], (v,key,phase)
                series.setdefault(kind+"/"+key+"/"+phase,{})[v] = sample
            if kind == "updates":
                for size in sizes:
                    data = rows(folder/f"updates-{size}.jsonl")
                    assert data[-1]["complete"] and data[-1]["size"] == size
                    for name in ("edit", "queryMiss", "queryHit"):
                        batch = [s for s in data if s.get("stage")==name]
                        assert [s["round"] for s in batch] == list(range(env["edits"]))
                        put(str(size),[s["ms"] for s in batch],name+"Ms")
                    for name in ("rename","delete","relation","unchanged"):
                        batch = [s for s in data if s.get("stage")==name]
                        assert [s["round"] for s in batch] == list(range(env["structural"]))
                        assert stats([s["ms"] for s in batch]) == saved[f"updates/{size}/{name}Ms"]
                continue
            batches = {}
            for i in range(env["rounds"]):
                doc = load(folder/f"{task}-{i+1}.json")
                if kind != "legacy":
                    assert batches.setdefault("environment",doc["environment"])==doc["environment"]
                data = doc.get("results",doc.get("observations"))
                for size in sizes:
                    selected = [r for r in data if r.get("size",r.get("nodes"))==size]
                    if kind=="mock":
                        assert [r["mode"] for r in selected] == list(modes)
                        assert all(r["edges"]==2*size for r in selected)
                    else:
                        assert len(selected)==1
                        row = selected[0]
                        if kind=="legacy":
                            assert row["edges"]==size*3.8
                        else:
                            assert row["drawn"]>0 and row["searchVerified"]
                            assert [m["mode"] for m in row["modes"]]==list(modes)
                            assert all(0<row[k]<=row["firstGraphMs"] for k in ["indexReceivedMs","persistedMs"])
                    batches.setdefault(size,[]).append(selected)
            if "environment" in batches:
                assert release.setdefault(kind,batches["environment"])==batches["environment"]
            for size in sizes:
                batch = batches[size]
                if kind=="mock":
                    for j,mode in enumerate(modes):
                        put(f"{size}/{mode}",[r[j]["modeInitializationWallMs"] for r in batch],"modeInitializationWallMs")
                else:
                    names = (["oneEditMs","heapDeltaMiB","parseResolveMs","queryMs","cachedMs","repeatMs","fullRebuildAndCompareMs"]
                             if kind=="legacy" else
                             ["firstGraphMs","indexReceivedMs","persistedMs","transactionMs","searchReadyMs",
                              "zipToFirstDrawMs","warmReloadMs","blockingMs","mainHeapMiB","gridPickToInspectorMs"])
                    for key in names:
                        put(str(size),[r[0][key] for r in batch],key)
                    if kind=="web":
                        for j,mode in enumerate(modes):
                            for key in (["panWallMs","initWallMs"] if j else ["panWallMs"]):
                                put(f"{size}/{mode}",[r[0]["modes"][j][key] for r in batch],key)
                        for worker in ("indexer.js","layout.js"):
                            used = [w["heap"]["usedSize"]/1048576 for r in batch for w in r[0]["workers"]
                                    if w["script"]==worker and w.get("heap")]
                            if len(used)==len(batch):
                                put(str(size),used,worker+"HeapMiB",True)
    assert len(platform)==1
    primary = {}
    for kind,name,ref in (("legacy","oneEditMs","0.4.0"),("legacy","heapDeltaMiB","0.4.0"),
                          ("web","firstGraphMs","0.3.0"),("web","zipToFirstDrawMs","0.3.0"),
                          ("web","firstGraphMs","0.4.0")):
        sample = series[kind+"/50000/"+name]
        primary[name+"-"+ref]=compare(sample[ref],sample["0.4.1"])
    for mode in modes:
        sample = series[f"mock/50000/{mode}/modeInitializationWallMs"]
        for v in ("0.2.0","0.4.0"):
            primary[mode+"-"+v]=compare(sample[v],sample["0.4.1"])
    gates = {}
    for kind,metric in (("legacy","oneEditMs"),("updates","editMs")):
        sample = series[f"{kind}/50000/{metric}"]
        candidate = stats(sample["0.4.1"])
        gates[kind+"Median"] = candidate["median"] <= 350
        gates[kind+"Tail"] = candidate["p95"] <= 0.7*stats(sample["0.4.0"])["p95"]
    gates["heap"] = primary["heapDeltaMiB-0.4.0"]["medianChangePercent"] <= -20
    for k in ("firstGraphMs-0.3.0","zipToFirstDrawMs-0.3.0","firstGraphMs-0.4.0"):
        gates[k] = primary[k]["medianChangePercent"] <= 0
    aggregates = {k:{v:stats(s) for v,s in by_version.items()} for k,by_version in series.items()}
    result=dict(environment=list(platform)[0],identities=identities,primary=primary,p0=gates,statistics=aggregates)
    if (root/"archive.jsonl").exists():
        result["archives"]=archives(root/"archive.jsonl",identities)
    return result


def archives(file,identities):
    header,*data,end=rows(file)
    assert end["complete"] and end["end"]>header["start"]
    rounds=header["rounds"]
    commits=[entry["commit"] for entry in header["versions"]]
    assert rounds>=3 and len(commits)==3 and not any(entry["dirty"] for entry in header["versions"])
    assert commits==[identities["web/"+v] for v in versions]
    assert len(data)==len(sizes)*2*len(versions)*rounds
    result={}
    for size in sizes:
        assert len({(r["units"],r["links"]) for r in data if r["size"]==size})==1
        for level in (0,6):
            compressed=[r for r in data if r["size"]==size and r["level"]==level]
            assert len({r["sha256"] for r in compressed})==1
            for v,sha in zip(versions,commits):
                sample=[r for r in compressed if r["commit"]==sha]
                assert [r["round"] for r in sample]==list(range(rounds))
                for key in ("importMs","parseMs","decodeOnlyMs"):
                    result.setdefault(f"{size}/{level}/{key}",{})[v]=stats([r[key] for r in sample])
    return result


def lifetime(folder, archive):
    data = rows(folder/"cycles.jsonl")
    workload = load(folder/"workload.json")
    assert data == load(folder/"lifetime.json")
    assert workload["archiveHash"]==hashlib.sha256(archive.read_bytes()).hexdigest()
    assert workload["end"]-workload["start"] >= 7200 and data[-1]["seconds"]>=7200
    assert len(data)==workload["cycles"]>=500 and workload["modeChanges"]==4*len(data)
    for i,s in enumerate(data):
        assert s["cycle"]==i+1 and (i==0 or data[i-1]["seconds"] < s["seconds"])
        assert s["workers"]==2 and s["workerScripts"]==["indexer.js","layout.js"]
        assert s["canvases"]==1 and s["contexts"]==0 and s["stale"]==0
        assert s["globals"]==data[0]["globals"]
    trend={}
    for name in ("workers","canvases","contexts","globals","stale","attachedNodes","Nodes",
                 "Documents","JSEventListeners","JSHeapUsedSize","JSHeapTotalSize"):
        seq=[s[name] for s in data]
        trend[name]=dict(**stats(seq), minimum=min(seq), first50=statistics.median(seq[:50]),
                         last50=statistics.median(seq[-50:]),
                         perCycleSlope=statistics.linear_regression(range(len(seq)),seq).slope,
                         medians50=[statistics.median(seq[i:i+50]) for i in range(0,len(seq),50)])
    return dict(workload=workload,trend=trend)


if __name__=="__main__":
    p=argparse.ArgumentParser()
    p.add_argument("input",type=Path)
    p.add_argument("output",type=Path)
    p.add_argument("--soak-archive",type=Path,help="Assess a duration test instead of the timing matrix")
    args=p.parse_args()
    if not __debug__:
        raise RuntimeError("Run validation without Python optimization")
    result=lifetime(args.input,args.soak_archive) if args.soak_archive else assess(args.input)
    with args.output.open("x",encoding="utf8") as stream:
        json.dump(result,stream,indent=2)
    print(result.get("p0",result.get("workload")))
    if "p0" in result and not all(result["p0"].values()):
        raise SystemExit("Performance gate failed")

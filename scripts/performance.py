"""Summarize every run from the unchanged 0.2, 0.3 and 0.4 harnesses."""
import argparse
import json
import math
import platform
import statistics
from collections import defaultdict
from pathlib import Path

parser = argparse.ArgumentParser()
parser.add_argument("folder", type=Path)
parser.add_argument("--runs", type=int, default=5)
parser.add_argument("--candidate",default="0.4.0-final")
args = parser.parse_args()
points = defaultdict(list)
environments = {}
files = []

def record(version, name, value):
    if value is not None:
        assert math.isfinite(value),name
        points[version + "/" + name].append(value)

for version in ["0.2.0", "0.3.0", args.candidate]:
    for kind in ["render"] if version=="0.2.0" else ["render","documents","standalone"]:
        for i in range(1,args.runs+1):
            path = args.folder / f"{kind}-{version}-{i}.json"
            files.append(path.name)
            sample = json.loads(path.read_text(encoding="utf-8-sig"))
            environment=sample.get("environment") or [sample["platform"],sample["node"]]
            assert environments.setdefault(version+"/"+kind,environment)==environment
            sizes = set()
            for row in sample.get("observations",sample.get("results")):
                size=row.get("nodes",row.get("size"))
                sizes.add(size)
                prefix=f"{kind}/{size}/"
                if kind=="render":
                    prefix+=row["mode"]+"/"
                    if size==50000:assert row["edges"]==100000
                if kind=="documents" and size==50000:assert row["edges"]==190000
                def metrics(obj,base):
                    for k,v in obj.items():
                        if k.endswith("Ms") and isinstance(v,list):
                            for elapsed in v:record(version,base+k,elapsed)
                        elif k.endswith(("Ms","MiB")) or k=="workers":record(version,base+k,v)
                metrics(row,prefix)
                for mode in row.get("modes",[]):
                    metrics(mode,prefix+mode["mode"]+"/")
            expected={1000,10000,50000} if version=='0.2.0' else {32,1000,10000,50000}
            assert sizes==expected,path

def summarize(values):
    return {"n":len(values),"median":round(statistics.median(values),3),
            "p95":round(sorted(values)[math.ceil(.95*len(values))-1],3)}
result={"os":platform.platform(),"architecture":platform.machine(),"processor":platform.processor(),
        "environment":environments,"sources":files,"p95":"nearest rank","runs":args.runs,
        "metrics":{key:summarize(values) for key,values in sorted(points.items())}}
for key in points:
    if not key.endswith("IntervalsMs"):assert len(points[key])==args.runs,key
(args.folder/"summary.json").write_text(json.dumps(result,indent=2)+"\n",encoding="utf8")
for key,summary in result["metrics"].items():
    if "/50000/" in key and key.endswith(("oneEditMs","modeInitializationWallMs","queryMs","cachedMs","zipToFirstDrawMs","panWallMs")):
        print(key,summary)

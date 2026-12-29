"""Run after the packaged browser suite. Requires jsonschema 4.25.1."""
import argparse
import json
import subprocess
from pathlib import Path
from jsonschema import Draft202012Validator as Validator

root=Path(__file__).resolve().parents[1]
parser=argparse.ArgumentParser(description=__doc__)
parser.add_argument("--input",type=Path,default=root/"reports/browser/continuity",
                    help="Packaged continuity test output directory")
out=parser.parse_args().input
example=json.loads(subprocess.check_output(["node","--import","tsx","scripts/core-example.ts"],cwd=root))
def read(p):
    return json.loads(p.read_text(encoding="utf-8-sig"))
graph=read(out/"graph.json")
for name,records in [
    ("node",graph["nodes"]+example["graph"]["nodes"]),
    ("relation",graph["relations"]+example["graph"]["relations"]),
    ("document",read(out/"sources.json")+example["documents"]),
    ("query-result",read(out/"results.json")+example["results"]),
    ("error",[example["exampleError"]]),
]:
    schema=read(root/"schemas/v1"/(name+".json"))
    Validator.check_schema(schema)
    check=Validator(schema)
    for item in records:
        check.validate(item)
    assert not check.is_valid({**records[0],"version":2})
    print("PASS",name,len(records))

import json
import re
from pathlib import Path

p = Path("tools/apk")
result = {}
for name in [
    "g1/b",
    "b0/b",
    "g0/h",
    "q0/d",
    "y/a",
    "h0/a",
    "a0/a",
    "h1/e",
    "i1/a",
    "i0/a",
    "j0/a",
]:
    f = next(p.glob("smali*/" + name + ".smali"))
    strings = re.findall('const-string \\w+, "([a-zA-Z0-9._/]{2,50})"', f.read_text())
    result[name] = list(dict.fromkeys(strings))
Path("analysis/channels.json").write_text(json.dumps(result, indent=2) + "\n")

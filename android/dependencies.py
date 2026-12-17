import collections
import json
import re
import shutil
from pathlib import Path

original = Path("tools/apk")
current = Path("tools/modified")


def paths(root):
    return {
        f.relative_to(f.parents[len(f.parts) - len(root.parts) - 2]).as_posix()[:-6]: f
        for f in root.glob("smali*/**/*.smali")
    }


old = paths(original)
new = paths(current)


def edges(f):
    return set(re.findall(r"L([\w$/]+);", f.read_text())) & old.keys()


roots = {
    k
    for k in new
    if k.startswith(
        (
            "androidx/",
            "com/",
            "org/",
            "io/",
            "dev/",
            "kotlin",
            "okhttp",
            "android/",
            "java",
            "dalvik/",
            "retrofit",
            "net/",
            "kotlinx/",
            "j$/",
            "k/",
            "jni/",
        )
    )
}
roots.update(
    k
    for k in new
    if k.split("/")[0]
    in [
        "a1",
        "h1",
        "i1",
        "i0",
        "y",
        "h0",
        "z",
        "a0",
        "q0",
        "f0",
        "b0",
        "g0",
        "g1",
        "j1",
        "j0",
        "o0",
        "m0",
    ]
)
seen = set()
queue = list(roots)
while queue:
    k = queue.pop()
    if k in seen:
        continue
    seen.add(k)
    queue.extend(edges(new.get(k, old[k])) - seen)
restore = seen - new.keys()
print(
    "classes",
    len(old),
    len(new),
    len(seen),
    "restore",
    len(restore),
    sorted(restore)[:35],
)
print(collections.Counter(k.split("/")[0] for k in new.keys() - seen).most_common(25))
assert len(restore) < 100 and not any(x.startswith("com/sxwl/") for x in restore)
for k in restore:
    target = current / old[k].relative_to(original)
    target.parent.mkdir(exist_ok=True, parents=True)
    shutil.copy2(old[k], target)
# Remove only disconnected subgraphs still referencing a removed class.
missing = old.keys() - (new.keys() | restore)
remaining = {k: edges(new[k]) for k in new.keys() - seen}
while True:
    invalid = {k for k, e in remaining.items() if e & missing}
    if not invalid:
        break
    for k in invalid:
        new[k].unlink()
        del remaining[k]
    missing.update(invalid)
Path("analysis/dependencies.json").write_text(
    json.dumps(
        {
            "original": len(old),
            "retained": len(old) - len(missing),
            "restored": sorted(restore),
        },
        indent=2,
    )
    + "\n"
)

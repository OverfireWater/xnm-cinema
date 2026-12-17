import collections
import hashlib
import json
import re
import shutil
import xml.etree.ElementTree as ET
import zipfile
from pathlib import Path

src = Path("tools/apk")
dst = Path("tools/modified")
out = Path("analysis")
apk = Path("samples/original.apk")
assert (
    hashlib.sha256(apk.read_bytes()).hexdigest()
    == "40e46dffad93fd21f02c5828de637b71ef95235a1101851ffaed98506f64e4ad"
)
if dst.exists():
    shutil.rmtree(dst)
shutil.copytree(src, dst)
ns = "http://schemas.android.com/apk/res/android"
ET.register_namespace("android", ns)
a = "{" + ns + "}"
m = ET.parse(dst / "AndroidManifest.xml")
root = m.getroot()
app = root.find("application")
vendors = [
    "bytedance",
    "bykv",
    "byted",
    "beizi",
    "baidu",
    "kwad",
    "kwai",
    "kuaishou",
    "qq",
    "sigmob",
    "ss",
    "sxwl",
    "windmill",
    "yxcorp",
]
prefix = tuple("com." + v + "." for v in vendors)


def dump(name, data):
    (out / (name + ".json")).write_text(
        json.dumps(data, indent=2, ensure_ascii=False) + "\n"
    )


items = []
for c in list(app):
    n = c.get(a + "name", "")
    remove = n.startswith(prefix) or c.get(a + "targetActivity", "").startswith(prefix)
    if c.tag in ["activity", "service", "receiver", "provider", "activity-alias"]:
        items.append(
            {
                "kind": c.tag,
                "name": n,
                "exported": c.get(a + "exported"),
                "removed": remove,
            }
        )
    if remove:
        app.remove(c)
dump("components", items)
print(collections.Counter(x["kind"] for x in items), sum(x["removed"] for x in items))
perms = []
for c in list(root):
    n = c.get(a + "name", "")
    remove = n.endswith(
        (
            ".AD_ID",
            ".TT_PANGOLIN",
            ".KW_SDK_BROADCAST",
            ".QUERY_ALL_PACKAGES",
            ".ACCESS_FINE_LOCATION",
            ".ACCESS_COARSE_LOCATION",
            ".READ_PHONE_STATE",
            ".GET_TASKS",
            ".ACCESS",
            "msa",
        )
    ) or n.startswith("android.permissio.")
    if c.tag == "uses-permission":
        perms.append({"name": n, "removed": remove})
    if remove:
        root.remove(c)
dump("permissions", perms)
m.write(dst / "AndroidManifest.xml", encoding="utf-8", xml_declaration=True)
reg = (
    src / "smali_classes4/io/flutter/plugins/GeneratedPluginRegistrant.smali"
).read_text()
dump("plugins", dict(re.findall(r"Error registering plugin (\w+), ([\w.]+)", reg)))
z = zipfile.ZipFile(apk)
hosts = collections.Counter()
for name in z.namelist():
    if name.endswith((".dex", ".so", ".json")):
        hosts.update(
            h.decode().lower()
            for h in re.findall(rb"https?://([\w.-]+\.[a-zA-Z]{2,})", z.read(name))
        )
dump("hosts", dict(hosts.most_common()))
print(hosts.most_common(16))
bridge = dst / "smali_classes3/i0/a.smali"
s = bridge.read_text()
start = s.index("    :pswitch_0\n")
end = s.index("    :sswitch_data_0", start)
s = (
    s[:start]
    + """    :pswitch_0
    :pswitch_4
    const-string v0, "rewardVideo"
    goto :unavailable
    :pswitch_2
    const-string v0, "interstitial"
    goto :unavailable
    :pswitch_3
    const-string v0, "init"
    :unavailable
    const-string v1, "onError"
    invoke-static {v0, v1}, Li0/a;->a(Ljava/lang/String;Ljava/lang/String;)V
    goto :goto_1
    :pswitch_1
    const-string v0, "sixiang_android"
    goto :reply
    :goto_1
    const-string v0, "success"
    :reply
    invoke-interface {p2, v0}, Lio/flutter/plugin/common/MethodChannel$Result;->success(Ljava/lang/Object;)V
    return-void

"""
    + s[end:]
)
bridge.write_text(s)
for folder in dst.glob("smali*"):
    for v in vendors:
        path = folder / "com" / v
        if path.is_dir():
            shutil.rmtree(path)
for v in ["k0", "l0", "n0"]:
    shutil.rmtree(dst / "smali_classes3" / v)
for path in (dst / "assets").iterdir():
    if path.name not in ["flutter_assets", "supplierconfig.json"]:
        if path.is_dir():
            shutil.rmtree(path)
        else:
            path.unlink()
for path in dst.glob("lib/*/*.so"):
    if path.name.startswith(
        ("libtt", "libpangle", "libPgl", "libavmdl", "libtobEmbed")
    ):
        path.unlink()
# Keep platform view registration and return an empty Android view with the normal error callback.
for group, cls, factory, layout in [
    ("o0", "a", "b", "FrameLayout"),
    ("m0", "d", "h", "LinearLayout"),
]:
    folder = dst / "smali_classes3" / group
    for f in folder.iterdir():
        if f.stem not in [cls, factory]:
            f.unlink()
    path = folder / (cls + ".smali")
    s = path.read_text()
    start = s.index(".method public constructor")
    end = s.index("->d:Lio/flutter/plugin/common/MethodChannel;", start) + len(
        "->d:Lio/flutter/plugin/common/MethodChannel;"
    )
    path.write_text(f""".class public L{group}/{cls};
.super Ljava/lang/Object;
.implements Lio/flutter/plugin/platform/PlatformView;
.implements Ljava/lang/Runnable;
.field private a:Landroid/widget/{layout};
.field private b:Ljava/util/Map;
.field private c:Landroid/app/Activity;
.field private d:Lio/flutter/plugin/common/MethodChannel;
{s[start:end]}
    iget-object p1, p0, L{group}/{cls};->a:Landroid/widget/{layout};
    invoke-virtual {{p1, p0}}, Landroid/view/View;->post(Ljava/lang/Runnable;)Z
    return-void
.end method
.method public run()V
    .locals 3
    iget-object v0, p0, L{group}/{cls};->d:Lio/flutter/plugin/common/MethodChannel;
    const-string v1, "onError"
    const/4 v2, 0x0
    invoke-virtual {{v0,v1,v2}}, Lio/flutter/plugin/common/MethodChannel;->invokeMethod(Ljava/lang/String;Ljava/lang/Object;)V
    return-void
.end method
.method public dispose()V
    .locals 0
    return-void
.end method
.method public getView()Landroid/view/View;
    .locals 1
    iget-object v0, p0, L{group}/{cls};->a:Landroid/widget/{layout};
    return-object v0
.end method
""")

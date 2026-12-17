"""Check the generated file, not the working directory, and write comparison evidence."""

import json
from hashlib import sha256
from pathlib import Path
from subprocess import run
from zipfile import ZipFile

from androguard.core.apk import APK
from loguru import logger

logger.remove()
result = {}
for name, report in [
    ("samples/original.apk", "signature"),
    ("release/xnm-test.apk", "test-signature"),
]:
    with Path("analysis", report + ".txt").open("w") as log:
        run(
            [
                "java",
                "-jar",
                "tools/apksigner.jar",
                "verify",
                "--verbose",
                "--print-certs",
                name,
            ],
            stdout=log,
            check=True,
        )
    apk = APK(name)
    with ZipFile(name) as z:
        assert z.testzip() is None and apk.is_valid_APK()
        assert apk.get_main_activity() == "com.jinrisyxj.measure.xnme.MainActivity"
        info = {
            "package": apk.get_package(),
            "version": apk.get_androidversion_name(),
            "activity": apk.get_main_activity(),
            "permissions": len(apk.get_permissions()),
            "libraries": [
                e.split("/")[-1] for e in z.namelist() if e.startswith("lib/arm64-v8a/")
            ],
        }
        for abi in ["arm64-v8a", "armeabi-v7a"]:
            for lib in ["libapp.so", "libflutter.so"]:
                key = f"lib/{abi}/{lib}"
                info[key] = sha256(z.read(key)).hexdigest()
        result[name] = info
        if name.startswith("release/"):
            assert not set(z.namelist()) & {
                "assets/gdt_plugin/gdtadv2.jar",
                "assets/bdxadsdk.jar",
            }
            dex = b"".join(z.read(x) for x in z.namelist() if x.endswith(".dex"))
            assert b"Lcom/sxwl/" not in dex
            assert all(
                x in dex
                for x in [
                    b"flutter_player_av/methods",
                    b"flutter_dlna",
                    b"flutter_pip/methods",
                    b"DownloadService",
                ]
            )
            for permission in [
                "READ_PHONE_STATE",
                "QUERY_ALL_PACKAGES",
                "ACCESS_FINE_LOCATION",
            ]:
                assert "android.permission." + permission not in apk.get_permissions()
for key in info:
    if key.startswith("lib/"):
        assert len({row[key] for row in result.values()}) == 1
Path("analysis/compare.json").write_text(json.dumps(result, indent=2) + "\n")
print(
    "PASS signatures, manifests, ad plugin removal, media plugins, Flutter and AOT SHA-256 on both ABIs"
)

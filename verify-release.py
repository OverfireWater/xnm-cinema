"""Run from the repository root after package-all.sh."""

from hashlib import sha256
from pathlib import Path
from zipfile import ZipFile

release = Path("release")
program = release / "xnm-win-x64.exe"
web = release / "xnm-web.zip"
android = release / "xnm-mobile.apk"
exe = program.read_bytes()
pe = int.from_bytes(exe[60:64], "little")
assert exe[:2] == b"MZ" and exe[pe : pe + 6] == b"PE\x00\x00\x64\x86"
with ZipFile(web) as z:
    assert z.testzip() is None
    files = [x for x in z.namelist() if not x.endswith("/")]
    assert "index.html" in files
    for f in files:
        assert z.read(f) == Path("app/dist", f).read_bytes()
        assert z.read(f) in exe, f
    print("Verified", len(files), "web assets embedded in Windows x64 binary")
with ZipFile(android) as mobile:
    assert mobile.testzip() is None
    for f in files:
        path = "assets/" + f
        assert path in mobile.namelist(), path
        if f.startswith("media/"):
            assert mobile.read(path) == Path("app/dist", f).read_bytes()
    print("Verified Android asset set and media contents")
with (release / "SHA256SUMS").open("w") as sums:
    for artifact in (web, program, android, release / "xnm-sync.zip"):
        print(
            sha256(artifact.read_bytes()).hexdigest(),
            artifact.name,
            sep="  ",
            file=sums,
        )

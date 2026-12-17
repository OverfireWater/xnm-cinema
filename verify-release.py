"""Run from the repository root after build.sh and android/build.sh."""

from hashlib import sha256
from pathlib import Path
from zipfile import ZipFile

release = Path("release")
program = release / "xnm-win-x64.exe"
web = release / "xnm-web.zip"
android = release / "xnm-test.apk"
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
with (release / "SHA256SUMS").open("w") as sums:
    for artifact in (web, program, android):
        print(
            sha256(artifact.read_bytes()).hexdigest(),
            artifact.name,
            sep="  ",
            file=sums,
        )

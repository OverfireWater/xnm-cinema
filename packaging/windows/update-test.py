"""Wine integration test for the Windows transaction (no real WebView2 required).
Use a fresh disposable prefix with QINGJU_TEST_PREFIX=$WINEPREFIX and pass
WEBVIEW2_BOOTSTRAPPER=/path/to/MicrosoftEdgeWebview2Setup.exe. Run from repo root.
"""

import hashlib
import json
import os
import shutil
import subprocess as sp
import tempfile
import time
from pathlib import Path

prefix = Path(os.environ["WINEPREFIX"]).resolve()
assert os.environ.get("QINGJU_TEST_PREFIX") == str(prefix)
root = Path(__file__).resolve().parents[2]
bootstrap = Path(os.environ["WEBVIEW2_BOOTSTRAPPER"]).resolve(strict=True)
assert (
    hashlib.sha256(bootstrap.read_bytes()).hexdigest()
    == "8d44f412d5e751fa5b8c894c4454897f575a9be2872d6a50a50df41bf9639309"
)
run = lambda *cmd, **kw: sp.run(cmd, check=True, timeout=120, **kw)
env = dict(os.environ, WINEDLLOVERRIDES="winemenubuilder.exe,mscoree,mshtml=d")
key = r"HKCU\Software\Microsoft\Windows\CurrentVersion\Uninstall\QingJu"
wv = (
    r"HKCU\Software\Microsoft\EdgeUpdate\Clients\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}"
)


def wine(*args, check=True):
    return sp.run(
        ["wine64", *args], env=env, check=check, timeout=120, capture_output=True
    )


def build(temp):
    mod = temp / "desktop"
    mod.mkdir()
    for name in ["go.mod", "go.sum"]:
        shutil.copyfile(root / "desktop" / name, mod / name)
    for sub in ["internal/update", "internal/winupdate", "cmd/release", "cmd/updater"]:
        shutil.copytree(root / "desktop" / sub, mod / sub)
    shutil.copyfile(root / "packaging/windows/update-probe.go", mod / "main.go")
    args = ["go", "run", "-buildvcs=false", "./cmd/release"]
    run(*args, "keygen", "-dir", temp / "keys", cwd=mod)
    pub = (temp / "keys/public.key").read_text().strip()
    builds = {}
    for v in ["2.4.2", "2.4.3", "2.4.4"]:
        stage = temp / v
        stage.mkdir()
        (stage / "version.txt").write_text(v + "\n")
        (stage / "CHANGELOG.md").write_text("更新验收 " + v + "\n")
        (stage / f"qingju_{v}-1_amd64.deb").write_bytes(b"linux fixture only")
        goenv = dict(os.environ, GOOS="windows", GOARCH="amd64", CGO_ENABLED="0")
        flags = f"-s -w -H windowsgui -X main.version={v} -X xnm/desktop/internal/winupdate.version={v} -X xnm/desktop/internal/update.testPublicKey={pub}"
        for target, src in [("QingJu.exe", "."), ("Updater.exe", "./cmd/updater")]:
            run(
                "go",
                "build",
                "-tags",
                "qingju_testkey",
                "-trimpath",
                "-buildvcs=false",
                "-ldflags",
                flags,
                "-o",
                stage / target,
                src,
                cwd=mod,
                env=goenv,
            )
        shutil.copyfile(bootstrap, stage / bootstrap.name)
        run(
            "convert",
            root / "app/public/logo.png",
            "-define",
            "icon:auto-resize=256,128,64,48,32,24,16",
            stage / "qingju.ico",
        )
        setup = stage / f"qingju_{v}_windows_x64_setup.exe"
        run(
            "makensis",
            "-V1",
            f"-DVERSION={v}",
            f"-DWORK={stage}",
            f"-DOUTPUT={setup}",
            root / "packaging/windows/setup.nsi",
        )
        run(
            *args,
            "sign",
            "-key",
            temp / "keys/private.key",
            "-source",
            stage,
            "-packages",
            stage,
            "-out",
            stage,
            cwd=mod,
        )
        builds[v] = stage
    return builds


def exercise(builds):
    drive = prefix / "drive_c"
    folder = drive / "青橘 更新测试"
    app = folder / "QingJu.exe"
    log = drive / "probe.log"
    assert not folder.exists() and not log.exists()
    assert wine("reg", "query", key, check=False).returncode != 0
    username = wine("cmd", "/c", "echo %USERNAME%").stdout.decode().strip()
    home = drive / "users" / username
    assert (home / "Desktop").resolve().is_relative_to(prefix)
    programs = home / "AppData/Roaming/Microsoft/Windows/Start Menu/Programs"
    assert programs.resolve().is_relative_to(prefix)
    links = [
        home / "Desktop/青橘放映室.lnk",
        programs / "青橘放映室.lnk",
        programs / "卸载青橘放映室.lnk",
    ]
    assert not any(p.exists() for p in links)
    fixture = wine("reg", "query", wv, "/v", "pv", check=False).returncode != 0
    if fixture:
        wine("reg", "add", wv, "/v", "pv", "/t", "REG_SZ", "/d", "1.0.0.0", "/f")

    def wait_for(message):
        deadline = time.monotonic() + 30
        while time.monotonic() < deadline:
            if log.exists() and message in log.read_text():
                return
            time.sleep(0.2)
        raise AssertionError(log.read_text() if log.exists() else "missing restart log")

    # Reproduce the desktop controller's hard links before the handoff. The
    # updater must never mutate bytes through a link or delete a cached file.
    cache = home / 'AppData/Local/QingJu/updates'
    base = cache / 'base-2.4.3'
    incoming = cache / 'incoming-probe'
    assert not base.exists() and not incoming.exists()
    base.mkdir(parents=True)
    incoming.mkdir()
    baseline = {}
    for name in ['version.txt', 'CHANGELOG.md', 'update.json', 'update.json.sig',
                 'qingju_2.4.3_windows_x64_setup.exe']:
        shutil.copyfile(builds['2.4.3'] / name, incoming / name)
        path = base / name
        os.link(incoming / name, path)
        assert path.stat().st_nlink == 2
        baseline[path] = (path.stat().st_ino, hashlib.sha256(path.read_bytes()).digest())

    def check_base():
        assert set(base.iterdir()) == set(baseline)
        for path, saved_identity in baseline.items():
            assert (path.stat().st_ino, hashlib.sha256(path.read_bytes()).digest()) == saved_identity, path

    def check(v):
        check_base()
        for name in ["QingJu.exe", "Updater.exe"]:
            assert (folder / name).read_bytes() == (builds[v] / name).read_bytes(), name
        assert v.encode() in wine("reg", "query", key, "/v", "DisplayVersion").stdout
        assert all(p.is_file() for p in links)
        assert not (home / "AppData/Local/Programs/QingJu/QingJu.exe").exists()

    def request(v, ok=True):
        source = incoming if v == '2.4.3' and ok else builds[v]
        resp = wine(app, "Z:" + str(source).replace("/", "\\"), check=False)
        if source == incoming:
            shutil.rmtree(incoming)
            assert all(p.stat().st_nlink == 1 for p in baseline)
        assert resp.returncode == (0 if ok else 3), (
            resp,
            log.read_text() if log.exists() else "",
        )

    try:
        installer = builds["2.4.2"] / "qingju_2.4.2_windows_x64_setup.exe"
        wine(
            builds["2.4.2"] / "QingJu.exe",
            "install",
            "Z:" + str(installer).replace("/", "\\"),
        )
        check("2.4.2")
        profile = home / "AppData/Roaming/QingJu.exe/Default/Local Storage/leveldb"
        profile.mkdir(parents=True, exist_ok=True)
        marker = profile / "qingju-probe.txt"
        assert not marker.exists()
        marker.write_text("收藏 观看历史 搜索记录 设置")
        data = folder / "user-owned.txt"
        data.write_text("收藏 观看历史 搜索记录 设置")
        signature = builds["2.4.3"] / "update.json.sig"
        good = signature.read_bytes()
        signature.write_bytes(b"invalid")
        request("2.4.3", False)
        signature.write_bytes(good)
        request("2.4.2", False)
        check("2.4.2")
        print("PASS signature rejection and non-upgrade rejection")
        request("2.4.3")
        wait_for("2.4.3 已更新至 2.4.3")
        check("2.4.3")
        print(
            "PASS actual NSIS silent upgrade, Unicode path with spaces, restart and readiness"
        )
        saved = {p: p.read_bytes() for p in [*folder.iterdir(), *links]}
        request("2.4.4")
        wait_for("已恢复至 2.4.3")
        check("2.4.3")
        assert "2.4.4 restart" in log.read_text()
        assert all(p.read_bytes() == b for p, b in saved.items())
        assert data.read_text() == "收藏 观看历史 搜索记录 设置"
        print(
            "PASS failed startup restored files, shortcuts, version and original process"
        )
        # Emulate a power loss between installation and the health check. Use a
        # snapshot of the real NSIS installation to exercise the recovery entry.
        state = home / "AppData/Local/QingJu/windows-update"
        txn_id = os.urandom(16).hex()
        work = state / ("txn-" + txn_id)
        work.mkdir()
        files = [
            folder / n
            for n in [
                "QingJu.exe",
                "Updater.exe",
                "Uninstall.exe",
                "qingju.ico",
                "LICENSE",
            ]
        ] + links
        sums = []
        for i, f in enumerate(files):
            (work / f"backup-{i}").write_bytes(saved[f])
            sums.append(hashlib.sha256(saved[f]).hexdigest())
        install = r"C:\青橘 更新测试"
        reg = {
            "DisplayVersion": "2.4.3",
            "DisplayName": "青橘放映室",
            "InstallLocation": install,
            "DisplayIcon": install + r"\qingju.ico",
            "UninstallString": '"' + install + r'\Uninstall.exe"',
            "QuietUninstallString": '"' + install + r'\Uninstall.exe" /S',
        }
        pending = {
            "ID": txn_id,
            "Install": install,
            "From": "2.4.3",
            "To": "2.4.4",
            "Phase": "starting",
            "Files": sums,
            "Text": reg,
            "Numbers": {"NoModify": 1, "NoRepair": 1},
        }
        (state / "pending.json").write_text(json.dumps(pending))
        shutil.copyfile(builds["2.4.4"] / "QingJu.exe", app)
        links[0].unlink()
        wine(app)
        wait_for("上次更新意外中断")
        check("2.4.3")
        assert "2.4.4 recover" in log.read_text()
        assert all(p.read_bytes() == b for p, b in saved.items())
        assert marker.read_text() == data.read_text()
        assert not (state / "result.txt").exists()
        print("PASS interrupted update recovery, profile and one-shot status")
        orphan = state / ('txn-' + os.urandom(16).hex())
        orphan.mkdir()
        other = state / 'txn-unrelated'
        other.mkdir()
        wine(app)
        assert not orphan.exists() and other.is_dir()
        other.rmdir()
        check_base()
        print('PASS hard-linked baseline contents and identities survived backup, rollback, recovery and cleanup')
        data.unlink()
        marker.unlink()
        wine(folder / "Uninstall.exe", "/S")
        run("wineserver64", "-w", env=env)
        assert not folder.exists() and not any(p.exists() for p in links)
        assert wine("reg", "query", key, check=False).returncode != 0
        check_base()
        shutil.rmtree(base)
        print("PASS uninstall after rollback, baseline preserved")
        log.unlink()
    finally:
        if fixture:
            wine("reg", "delete", wv, "/v", "pv", "/f")


with tempfile.TemporaryDirectory(prefix="qingju-win-test-") as tmp:
    exercise(build(Path(tmp)))

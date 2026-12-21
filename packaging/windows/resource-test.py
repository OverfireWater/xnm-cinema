"""Test the built x64 installer under Xvfb and an initialized disposable Wine64 prefix.

QINGJU_TEST_PREFIX=$WINEPREFIX xvfb-run -a python3 packaging/windows/resource-test.py \
  /tmp/qj243-win/qingju_2.4.3_windows_x64_setup.exe /tmp/qj243-win/evidence

Use --pe-only as the last argument to verify the packaged resources without Wine.
"""
import os
import re
import shutil
import struct
import subprocess as sp
import sys
import tempfile
import time
from pathlib import Path

root = Path(__file__).resolve().parents[2]
setup = Path(sys.argv[1]).resolve(strict=True)
version = re.fullmatch(r'qingju_(\d+\.\d+\.\d+)_windows_x64_setup.exe', setup.name)[1]
evidence = Path(sys.argv[2]).resolve()
evidence.mkdir(parents=True, exist_ok=True)
sizes = {16, 24, 32, 48, 64, 128, 256}


def resources(exe):
    """Resolve resource entries from the PE section, including relocated RVAs."""
    pe = exe.read_bytes()
    header, = struct.unpack_from('<I', pe, 60)
    assert pe[header:header+6] == b'PE\0\0\x64\x86', exe
    count, = struct.unpack_from('<H', pe, header+6)
    optional, = struct.unpack_from('<H', pe, header+20)
    start = header + 24 + optional
    section = next(i for i in range(start, start+40*count, 40) if pe[i:i+6] == b'.rsrc\0')
    rva, length, offset = struct.unpack_from('<III', pe, section+12)
    data = pe[offset:offset+length]

    def children(at):
        named, ids = struct.unpack_from('<HH', data, at+12)
        for j in range(named, named+ids):
            key, value = struct.unpack_from('<II', data, at+16+8*j)
            yield key, value & 0x7fffffff

    entries = {}
    for kind, directory in children(0):
        for rid, languages in children(directory):
            for _, leaf in children(languages):
                addr, size = struct.unpack_from('<II', data, leaf)
                assert 0 <= addr-rva <= len(data)-size
                entries[kind, rid] = data[addr-rva:addr-rva+size]
    return entries


def inspect(exe, ico):
    entries = resources(exe)
    group = next(d for (kind, _), d in entries.items() if kind == 14)
    assert struct.unpack_from('<HHH', group) == (0, 1, 7)
    found = set()
    for i in range(7):
        w, h, length, icon = struct.unpack_from('<BB6xIH', group, 6+14*i)
        assert w == h
        found.add(w or 256)
        image = entries[3, icon]
        assert len(image) == length and image in ico, (exe, w)
    assert found == sizes
    info = next(d for (kind, _), d in entries.items() if kind == 16)
    a, b, c = map(int, version.split('.'))
    fixed = info.index(struct.pack('<I', 0xfeef04bd))
    assert struct.unpack_from('<4I', info, fixed+8) == ((a<<16)+b, c<<16, (a<<16)+b, c<<16)
    expected = {'ProductName': '青橘放映室', 'FileVersion': version, 'ProductVersion': version,
                'LegalCopyright': '© 2026 xnm-cinema contributors',
                'OriginalFilename': exe.name if exe.name in ('QingJu.exe', 'Updater.exe') else setup.name,
                'FileDescription': {'QingJu.exe': '青橘放映室', 'Updater.exe': '青橘放映室更新程序'}.get(exe.name, '青橘放映室 x64 安装程序')}
    for key, value in expected.items():
        pos = info.index((key+'\0').encode('utf-16le')) + 2*(len(key)+1)
        assert info[(pos+3)&~3:].startswith((value+'\0').encode('utf-16le')), (exe, key)
    print('PASS', exe.name, 'RT_GROUP_ICON', sorted(found), 'RT_VERSION', version)


def check_images(folder):
    icon = folder / 'qingju.ico'
    ico = icon.read_bytes()
    for exe in [setup, folder/'QingJu.exe', folder/'Updater.exe']:
        inspect(exe, ico)
    if (folder/'Uninstall.exe').exists():
        inspect(folder/'Uninstall.exe', ico)
    stats = sp.check_output(['identify', '-format', '%w %h %k %[fx:standard_deviation]\\n', icon], text=True)
    print('width height colors standard_deviation\n'+stats)
    found = set()
    for row in stats.splitlines():
        w, h, colors, variation = row.split()
        assert w == h and int(colors) > 10 and float(variation) > .01
        found.add(int(w))
    assert found == sizes
    sp.run(['montage', icon, '-background', '#f4f6f8', '-tile', '7x1', '-geometry', '+12+12',
            evidence/'icons.png'], check=True)


def exercise(tmp):
    prefix = Path(os.environ['WINEPREFIX']).resolve()
    assert os.environ.get('QINGJU_TEST_PREFIX') == str(prefix)
    env = dict(os.environ, WINEDLLOVERRIDES='winemenubuilder.exe,mscoree,mshtml=d')
    key = r'HKCU\Software\Microsoft\Windows\CurrentVersion\Uninstall\QingJu'
    wv = r'HKCU\Software\Microsoft\EdgeUpdate\Clients\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}'
    wine = shutil.which('wine64') or '/usr/lib/wine/wine64'

    def run(*args, check=True):
        proc = sp.run([wine, *args], env=env, capture_output=True, timeout=120)
        if check and proc.returncode:
            raise AssertionError((proc.stdout, proc.stderr))
        return proc

    probe = tmp/'shell-probe.exe'
    sp.run(['go', 'build', '-buildvcs=false', '-tags', 'qingju_shelltest', '-o', probe,
            root/'packaging/windows/shell-probe.go'], cwd=root/'desktop', check=True,
           env=dict(os.environ, GOOS='windows', GOARCH='amd64', CGO_ENABLED='0'))
    user = run('cmd', '/c', 'echo %USERNAME%').stdout.decode().strip()
    home = prefix / 'drive_c/users' / user
    programs = home / 'AppData/Roaming/Microsoft/Windows/Start Menu/Programs'
    links = [home/'Desktop/青橘放映室.lnk', programs/'青橘放映室.lnk', programs/'卸载青橘放映室.lnk']
    folder = prefix/'drive_c/青橘 放映室测试'
    assert all(link.resolve().is_relative_to(prefix) and not link.exists() for link in links)
    assert not folder.exists() and run('reg', 'query', key, check=False).returncode
    fixture = run('reg', 'query', wv, '/v', 'pv', check=False).returncode != 0
    if fixture:
        run('reg', 'add', wv, '/v', 'pv', '/t', 'REG_SZ', '/d', '1.0.0.0', '/f')
    try:
        output = run(probe, 'Z:'+str(setup).replace('/', '\\'), r'C:\青橘 放映室测试', version)
        print(output.stdout.decode())
        assert all(p.is_file() for p in links)
        check_images(folder)
        # Capture an actual Wine shell window, with no WebView2 dependency.
        explorer = sp.Popen([wine, 'explorer.exe', r'C:\青橘 放映室测试'], env=env)
        try:
            for _ in range(60):
                windows = sp.run(['xdotool', 'search', '--onlyvisible', '--name', '青橘'], capture_output=True).stdout.splitlines()
                if windows:
                    break
                time.sleep(.25)
            assert windows, 'Wine Explorer did not open'
            time.sleep(1)
            sp.run(['/usr/bin/import', '-window', windows[-1], evidence/'installed.png'], check=True)
            sp.run(['xdotool', 'windowfocus', windows[-1], 'key', 'alt+F4'], check=True)
        finally:
            if explorer.poll() is None:
                explorer.terminate()
            explorer.wait(timeout=10)
    finally:
        if (folder/'Uninstall.exe').is_file():
            run(folder/'Uninstall.exe', '/S')
        if fixture:
            run('reg', 'delete', wv, '/v', 'pv', '/f')
    for _ in range(150):
        if not folder.exists():
            break
        time.sleep(.1)
    assert not folder.exists() and not any(link.exists() for link in links)
    assert run('reg', 'query', key, check=False).returncode
    print('PASS silent uninstall removed the installation, registry key and all three shortcuts')


with tempfile.TemporaryDirectory() as work:
    if '--pe-only' in sys.argv:
        sp.run(['7z', 'x', '-tNsis', '-y', '-o'+work, setup, 'QingJu.exe', 'Updater.exe', 'qingju.ico'],
               stdout=sp.DEVNULL, check=True)
        check_images(Path(work))
    else:
        exercise(Path(work))

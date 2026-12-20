"""Check platform, version, updater isolation and signatures of the three installers."""
from hashlib import sha256
from pathlib import Path
from subprocess import check_output, run
import os
import re
import sys
from zipfile import ZipFile

version = Path('version.txt').read_text().strip()
assert re.fullmatch(r'\d+\.\d+\.\d+', version)
release = Path(sys.argv[1]) if len(sys.argv) > 1 else Path(f'release/v{version}-adfree')
setup = release / f'qingju_{version}_windows_x64_setup.exe'
apk = release / f'qingju_{version}_android_adfree.apk'
deb = release / f'qingju_{version}-1_amd64.deb'
assert set(release.iterdir()) == {setup, apk, deb}, 'Unexpected release contents'
assert check_output(['dpkg-deb', '-f', deb, 'Version'], text=True).strip() == version + '-1'
assert check_output(['dpkg-deb', '-f', deb, 'Architecture'], text=True).strip() == 'amd64'
contents = check_output(['dpkg-deb', '-c', deb], text=True)
for part in ('/qingju-update\n', '/qingju-server\n', '/DesktopUpdate-', '/top.gzykzy.QingJu.policy'):
    assert part in contents, part
run(['7z', 't', '-tNsis', setup], check=True, stdout=-3)
for name in ['QingJu.exe', 'Updater.exe', 'Uninstall.exe']:
    exe = check_output(['7z', 'x', '-tNsis', '-so', setup, name])
    pe = int.from_bytes(exe[60:64], 'little')
    assert exe[:2] == b'MZ' and exe[pe:pe+6] == b'PE\0\0\x64\x86', name
    if name == 'QingJu.exe':
        assert b'qingjuUpdate' in exe and b'DesktopUpdate-' in exe
bt = Path('mobile/.build/android-15')
run(['java', '-jar', bt / 'lib/apksigner.jar', 'verify', apk], check=True)
env = dict(os.environ, LD_LIBRARY_PATH=str(bt / 'lib64'))
run([bt / 'zipalign', '-c', '4', apk], check=True, env=env)
info = check_output([bt / 'aapt2', 'dump', 'badging', apk], text=True, env=env).splitlines()[0]
assert f"versionName='{version}'" in info and "name='org.xnm.cinema'" in info, info
print(info)
dist = Path('app/dist')
with ZipFile(apk) as mobile:
    assert mobile.testzip() is None
    names = set(mobile.namelist())
    assert 'classes.dex' in names and not any('DesktopUpdate-' in n for n in names)
    for file in dist.rglob('*'):
        if file.is_file():
            path = 'assets/' + file.relative_to(dist).as_posix()
            assert path in names, path
            if file.suffix in {'.js', '.html'}:
                assert b'qingjuUpdate' not in file.read_bytes() and b'qingjuUpdate' not in mobile.read(path)
            else:
                assert mobile.read(path) == file.read_bytes(), path
for file in (deb, setup, apk):
    print(sha256(file.read_bytes()).hexdigest(), file.name, sep='  ')

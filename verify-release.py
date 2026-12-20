"""Check the three installers produced by package-all.sh from the project root."""
from hashlib import sha256
from pathlib import Path
from subprocess import check_output, run
import sys
from zipfile import ZipFile

version = '2.4.1'
release = Path(sys.argv[1]) if len(sys.argv) > 1 else Path(f'release/v{version}-adfree')
setup = release / f'qingju_{version}_windows_x64_setup.exe'
apk = release / f'qingju_{version}_android_adfree.apk'
deb = release / f'qingju_{version}-1_amd64.deb'
assert set(release.iterdir()) == {setup, apk, deb}, 'Unexpected release contents'
assert check_output(['dpkg-deb', '-f', deb, 'Version'], text=True).strip() == version + '-1'
assert check_output(['dpkg-deb', '-f', deb, 'Architecture'], text=True).strip() == 'amd64'
exe = check_output(['7z', 'x', '-tNsis', '-so', setup, 'QingJu.exe'])
pe = int.from_bytes(exe[60:64], 'little')
assert exe[:2] == b'MZ' and exe[pe:pe+6] == b'PE\0\0\x64\x86'
run(['java', '-jar', 'mobile/.build/android-15/lib/apksigner.jar', 'verify', apk], check=True)
dist = Path('app/dist')
with ZipFile(apk) as mobile:
    assert mobile.testzip() is None
    names = set(mobile.namelist())
    assert 'classes.dex' in names
    for file in dist.rglob('*'):
        if file.is_file():
            path = 'assets/' + file.relative_to(dist).as_posix()
            assert path in names, path
            if file.suffix not in {'.js', '.html'}:
                assert mobile.read(path) == file.read_bytes(), path
            if file.suffix in {'.js', '.html', '.css'}:
                assert file.read_bytes() in exe, path
for file in (deb, setup, apk):
    print(sha256(file.read_bytes()).hexdigest(), file.name, sep='  ')

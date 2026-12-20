"""Run on an isolated X11 desktop with an initialized disposable Wine64 prefix.

Usage: python3 packaging/windows/installer-test.py path/to/setup.exe
This exercises the actual NSIS UI. A registry fixture models an existing
WebView2 installation. WebView2 playback needs a separate Windows test.
"""
import os
import subprocess as sp
import sys
import time
from pathlib import Path

prefix = Path(os.environ['WINEPREFIX']).resolve()
assert os.environ.get('QINGJU_TEST_PREFIX') == str(prefix), 'Use a disposable Wine prefix'
setup = Path(sys.argv[1]).resolve(strict=True)
env = dict(os.environ, WINEDLLOVERRIDES='winemenubuilder.exe,mscoree,mshtml=d')
key = r'HKCU\Software\Microsoft\Windows\CurrentVersion\Uninstall\QingJu'
wv = r'HKCU\Software\Microsoft\EdgeUpdate\Clients\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}'
target = r'C:\QingJu Tests\Custom Path'
folder = prefix / 'drive_c/QingJu Tests/Custom Path'


def wine(*args, check=True):
    return sp.run(['wine64', *args], env=env, check=check, capture_output=True, timeout=45)


def xdo(*args):
    return sp.check_output(['xdotool', *args], text=True, stderr=sp.DEVNULL, timeout=10).strip()


def until(predicate):
    deadline = time.monotonic() + 35
    while time.monotonic() < deadline:
        if predicate():
            return
        time.sleep(.15)
    raise AssertionError(f'Timeout waiting for {predicate}')


def window():
    try:
        return '青橘放映室' in xdo('getactivewindow', 'getwindowname')
    except sp.CalledProcessError:
        return False


def unregistered():
    return wine('reg', 'query', key, check=False).returncode != 0


assert unregistered() and not folder.exists()
user = wine('cmd', '/c', 'echo %USERNAME%').stdout.decode().strip()
home = prefix / 'drive_c/users' / user
programs = home / 'AppData/Roaming/Microsoft/Windows/Start Menu/Programs'
links = {home / 'Desktop/青橘放映室.lnk': 'QingJu.exe',
         programs / '青橘放映室.lnk': 'QingJu.exe',
         programs / '卸载青橘放映室.lnk': 'Uninstall.exe'}
assert not any(link.exists() for link in links)
assert (home / 'Desktop').resolve().is_relative_to(prefix)
assert programs.resolve().is_relative_to(prefix)
fixture = wine('reg', 'query', wv, '/v', 'pv', check=False).returncode != 0
if fixture:
    wine('reg', 'add', wv, '/v', 'pv', '/t', 'REG_SZ', '/d', '1.0.0.0', '/f')
try:
    proc = sp.Popen(['wine64', str(setup)], env=env)
    until(window)
    xdo('key', 'Return')
    time.sleep(.6)
    xdo('key', 'ctrl+a')
    xdo('type', '--delay', '25', target)
    xdo('key', 'Return')
    until(lambda: all(p.exists() for p in links))
    time.sleep(.8)
    # Clear the launch checkbox on the finish page before closing the wizard.
    xdo('key', 'space', 'Return')
    assert proc.wait(timeout=20) == 0
    for binary in ['QingJu.exe', 'Updater.exe', 'Uninstall.exe']:
        assert (folder / binary).is_file(), binary
    print('PASS setup installed into the directory entered in the UI')
    for link, name in links.items():
        data = link.read_bytes()
        expected = target + '\\' + name
        assert expected.encode('utf-16le') in data or expected.encode() in data, link
    print('PASS desktop, start menu and uninstall shortcuts')
    command = wine('reg', 'query', key, '/v', 'UninstallString').stdout
    assert f'"{target}\\Uninstall.exe"'.encode() in command
    print('PASS system app management points at the same uninstaller')
    wine(str(folder / 'Uninstall.exe'), '/S')
    until(lambda: not folder.exists())
    assert unregistered() and not any(link.exists() for link in links)
    print('PASS uninstall removed the directory, shortcuts and registry entry')
finally:
    if fixture:
        wine('reg', 'delete', wv, '/v', 'pv', '/f')

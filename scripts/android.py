"""Build the local-first application using only a JDK and Android SDK build tools."""
import argparse
from getpass import getpass
from hashlib import sha256
import os
from pathlib import Path
import re
import shutil
import subprocess
from tempfile import TemporaryDirectory
import zipfile

from scripts.portable import render, ROOT

APP = ROOT / 'android'
EXE = '.exe' if os.name == 'nt' else ''
PACKAGE = 'org.beyondmuon.research'


def verify_contents(apk):
    required = {'AndroidManifest.xml', 'resources.arsc', 'classes.dex', 'assets/index.html'}
    with zipfile.ZipFile(apk) as archive:
        names = archive.namelist()
        if not required.issubset(names) or len(names) != len(set(names)) or archive.testzip():
            raise ValueError('missing, duplicate or broken APK entries')
        for name in set(names) - required:
            if not re.fullmatch(r'res/(?:drawable|mipmap|xml)[a-z0-9-]*/[a-z0-9_]+\.xml', name):
                raise ValueError('unexpected payload: ' + name)
        if archive.read('assets/index.html') != render(android=True).encode('utf-8'):
            raise ValueError('asset differs from bundled course UI and data')


def run(*args, password=None):
    env = os.environ.copy()
    env.pop('BM_SIGN_PASS', None)
    if password:
        env['BM_SIGN_PASS'] = password
    result = subprocess.run(args, env=env, stdout=subprocess.PIPE, stderr=subprocess.STDOUT,
                            encoding='utf-8', errors='replace')
    if result.returncode:
        raise RuntimeError(f'{Path(args[0]).name} failed: {result.stdout}')
    return result.stdout


def verify(apk, tools, java):
    verify_contents(apk)
    run(tools / ('zipalign'+EXE), '-c', '4', apk)
    cert = run(java, '-jar', tools / 'lib/apksigner.jar', 'verify', '--verbose', '--print-certs', apk)
    if not all(re.search(rf'Verified using v{v} scheme .*: true', cert) for v in (2, 3)):
        raise ValueError('APK must verify with both v2 and v3')
    print(cert.strip())
    # Legacy Windows aapt fails to open a full path containing Chinese characters.
    aapt = tools / ('aapt2'+EXE)
    info = run(aapt, 'dump', 'badging', apk)
    for line in (f"package: name='{PACKAGE}' versionCode='711' versionName='7.1.1'", "minSdkVersion:'26'",
                 "targetSdkVersion:'36'", f"launchable-activity: name='{PACKAGE}.MainActivity'"):
        if line not in info:
            raise ValueError('missing metadata: '+line+'\n'+info)
    permissions = run(aapt, 'dump', 'permissions', apk)
    declared = [line.strip() for line in permissions.splitlines() if 'permission' in line]
    if declared != ["uses-permission: name='android.permission.INTERNET'"] or 'application-debuggable' in info:
        raise ValueError('unexpected manifest permissions or debugging enabled')
    print('PASS: zipalign 4; exact offline asset; manifest, classes, resources only')
    print('PASS:', PACKAGE, '7.1.1 (711); SDK 26..target 36; launcher MainActivity; INTERNET only; non-debuggable')
    print('APK bytes:', apk.stat().st_size)
    print('APK SHA-256:', sha256(apk.read_bytes()).hexdigest())


def build(args, work, java, password):
    tools, platform = args.tools, args.platform
    aapt = tools / ('aapt2'+EXE)
    assets, classes, generated = work / 'assets', work / 'classes', work / 'generated'
    for directory in (assets, classes, generated):
        directory.mkdir()
    (assets / 'index.html').write_bytes(render(android=True).encode('utf-8'))
    unsigned, aligned, signed = (work / (name+'.apk') for name in ('base', 'aligned', 'signed'))
    run(aapt, 'compile', '--dir', APP / 'res', '-o', work / 'res.zip')
    run(aapt, 'link', '-I', platform, '--manifest', APP / 'AndroidManifest.xml', '--java', generated,
        '-A', assets, '-o', unsigned, work / 'res.zip')
    run(args.jdk / 'bin' / ('javac'+EXE), '--release', '8', '-encoding', 'UTF-8', '-classpath', platform,
        '-d', classes, *sorted(APP.glob('*.java')), *generated.rglob('R.java'))
    run(java, '-cp', tools / 'lib/d8.jar', 'com.android.tools.r8.D8', '--min-api', '26', '--release',
        '--lib', platform, '--output', work, *sorted(classes.rglob('*.class')))
    with zipfile.ZipFile(unsigned, 'a') as archive:
        archive.write(work / 'classes.dex', 'classes.dex', compress_type=zipfile.ZIP_DEFLATED)
    run(tools / ('zipalign'+EXE), '4', unsigned, aligned)
    run(java, '-jar', tools / 'lib/apksigner.jar', 'sign', '--ks', args.keystore, '--ks-key-alias', args.alias,
        '--ks-pass', 'env:BM_SIGN_PASS', '--v1-signing-enabled', 'false', '--v2-signing-enabled', 'true',
        '--v3-signing-enabled', 'true', '--v4-signing-enabled', 'false', '--out', signed, aligned, password=password)
    verify(signed, tools, java)
    with signed.open('rb') as source, args.out.open('xb') as dest:
        shutil.copyfileobj(source, dest)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    for opt in ('jdk', 'tools', 'out'):
        parser.add_argument('--'+opt, type=Path, required=True)
    parser.add_argument('--verify-only', action='store_true')
    parser.add_argument('--platform', type=Path, help='Android 36 android.jar')
    parser.add_argument('--keystore', type=Path, help='external PKCS12 signing store')
    parser.add_argument('--alias', default='beyondmuon')
    args = parser.parse_args()
    java = args.jdk / 'bin' / ('java'+EXE)
    if args.verify_only:
        return verify(args.out, args.tools, java)
    if not args.platform or not args.keystore or not args.keystore.is_file():
        parser.error('build requires --platform and an existing --keystore')
    if args.keystore.resolve().is_relative_to(ROOT):
        parser.error('keep signing material outside the repository')
    if args.out.suffix.lower() != '.apk' or args.out.exists():
        parser.error('choose a new .apk output path')
    password = os.environ.pop('BM_SIGN_PASS', None) or getpass('Key store password: ')
    args.out.parent.mkdir(parents=True, exist_ok=True)
    with TemporaryDirectory(prefix='apk-', dir=args.out.parent) as work:
        build(args, Path(work).resolve(), java, password)


if __name__ == '__main__':
    main()

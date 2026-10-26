# Copyright (c) 2026 João Vitor Coelho
# Licensed under the Business Source License 1.1 (BSL 1.1).
# See LICENSE file for details.
#
# pip front end for the BRcode terminal (the `pip` shell function runs this with python).
# Bootstraps pip from the bundled ensurepip wheel, blocks native wheels in the Play build,
# and regenerates $PYTHONUSERBASE/brcode-pybin.sh: app storage cannot exec console scripts
# (W^X), so each one becomes a shell function that hands the script to python.
import glob
import json
import os
import re
import subprocess
import sys
import tempfile

VALID_NAME = re.compile(r'^[A-Za-z_][A-Za-z0-9_-]*$')


def run(args, capture=False):
    return subprocess.run([sys.executable, '-m'] + args, capture_output=capture, text=True)


def ensure_pip():
    if run(['pip', '--version'], True).returncode == 0:
        return 0
    res = run(['ensurepip', '--user'], True)
    if res.returncode != 0:
        sys.stderr.write(res.stdout + res.stderr)
    return res.returncode


def play_check(rest):
    fd, report = tempfile.mkstemp(suffix='.json')
    os.close(fd)
    try:
        res = run(['pip', 'install', '--dry-run', '--quiet', '--report', report] + rest, True)
        if res.returncode != 0:
            sys.stderr.write(res.stdout + res.stderr)
            return res.returncode
        with open(report) as f:
            items = json.load(f).get('install', [])
    finally:
        os.unlink(report)
    bad = [
        i['metadata']['name']
        for i in items
        if not i['download_info']['url'].split('?')[0].split('#')[0].endswith('-none-any.whl')
    ]
    for name in bad:
        sys.stderr.write(f'BRcode Play build: {name} has native code. Install it from a BRcode pack instead.\n')
    return 1 if bad else 0


def script_owners(base):
    # Maps each console script to the python3.X whose user site-packages installed it: a RECORD path is
    # relative to site-packages, so $PYTHONUSERBASE/bin/<name> is listed as ../../../bin/<name>.
    owners = {}
    for record in sorted(glob.glob(os.path.join(base, 'lib', 'python3.*', 'site-packages', '*.dist-info', 'RECORD'))):
        version = record.split(os.sep)[-4]
        if not re.fullmatch(r'python3\.\d+', version):
            continue
        with open(record, errors='replace') as f:
            for row in f:
                path = row.split(',', 1)[0]
                if path.startswith('../../../bin/'):
                    owners[path[len('../../../bin/'):]] = version
    return owners


def is_script(path):
    # Native console scripts (ruff, uv) run from PATH.
    try:
        with open(path, 'rb') as f:
            return f.read(4) != b'\x7fELF'
    except OSError:
        return False


def write_pybin():
    base = os.environ.get('PYTHONUSERBASE')
    if not base:
        return
    lines = []  # pip and pip3 stay the shell functions that wrap this script
    for name, python in sorted(script_owners(base).items()):
        if VALID_NAME.match(name) and name not in ('pip', 'pip3') and is_script(os.path.join(base, 'bin', name)):
            lines.append(f'{name}() {{ {python} "$PYTHONUSERBASE/bin/{name}" "$@"; }}\n')
    os.makedirs(base, exist_ok=True)
    with open(os.path.join(base, 'brcode-pybin.sh'), 'w') as f:
        f.writelines(lines)


def main(argv):
    rc = ensure_pip()
    if rc != 0:
        return rc
    if argv[:1] == ['install']:
        if os.environ.get('BRCODE_FLAVOR') == 'play':
            rc = play_check(argv[1:])
            if rc != 0:
                return rc
        # Console scripts run as shell functions (write_pybin), so the "not on PATH" warning is wrong.
        argv = ['install', '--no-warn-script-location'] + argv[1:]
    rc = run(['pip'] + argv).returncode
    write_pybin()
    return rc


if __name__ == '__main__':
    sys.exit(main(sys.argv[1:]))

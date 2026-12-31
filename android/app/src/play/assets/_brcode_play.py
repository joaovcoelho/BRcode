# Copyright (c) 2026 João Vitor Coelho
# Licensed under the Business Source License 1.1 (BSL 1.1).
# See LICENSE file for details.
#
# Play edition only. Python imports this at start (sitecustomize.py and a .pth file, written by the play
# FlavorSupport.kt). Google Play forbids native code from outside the APK, so here pip installs no wheel
# that holds an ELF file, Python loads no library from the app's storage (the standard library's own,
# under the Python home, came with the app) and starts no program there or through the system linker.
# Not covered: `python -S` does not import this, and what a person types in the terminal is not
# controlled by it; Android itself refuses to start a downloaded program directly.
import os
import re
import sys
from importlib.abc import MetaPathFinder
from importlib.machinery import PathFinder

TARGET = 'pip._internal.operations.install.wheel'


def guard(module):
    import zipfile
    from pip._internal.exceptions import InstallationError

    # A pip without this function fails here, on purpose: it must not install unchecked.
    install = module.install_wheel

    def install_wheel(name, wheel_path, *args, **kwargs):
        with zipfile.ZipFile(wheel_path) as wheel:
            for item in wheel.infolist():
                with wheel.open(item) as f:
                    if f.read(4) == b'\x7fELF':
                        raise InstallationError(
                            f'BRcode Play edition: {name} has native code, which this edition cannot run.')
        return install(name, wheel_path, *args, **kwargs)

    module.install_wheel = install_wheel


def refused(event, args, home):
    """The library an import or ctypes may not load: in the app's data, outside the Python home."""
    if event == 'import':
        path = args[1]
    elif event == 'ctypes.dlopen':
        path = args[0]
    else:
        return None
    if not path:
        return None
    path = os.fsdecode(path) if isinstance(path, bytes) else str(path)
    if os.sep not in path:
        if event != 'ctypes.dlopen':
            return None
        # A bare name: the linker looks through LD_LIBRARY_PATH first.
        folders = os.environ.get('LD_LIBRARY_PATH', '').split(os.pathsep)
        path = next((p for p in (os.path.join(f, path) for f in folders if f) if os.path.exists(p)), None)
        if not path:
            return None
    real = os.path.realpath(path)
    home = os.path.realpath(home)
    # The Python home is <data>/files/python.
    data = os.path.dirname(os.path.dirname(home))
    return real if real.startswith(data + os.sep) and not real.startswith(home + os.sep) else None


LINKER = re.compile(r'(^|[;&|(]\s*|\bexec\s+)linker(64)?\s+\S|/(system|apex)/\S*/linker(64)?(\s+\S|$)')


def refused_start(event, args, home):
    """The program a launch may not start: the system linker, or native code in the app's data."""
    if event == 'os.system':
        command = os.fsdecode(args[0])
        return command if LINKER.search(command) else None
    if event not in ('subprocess.Popen', 'os.exec', 'os.posix_spawn'):
        return None
    program = os.fsdecode(args[0])
    words = [args[1]] if isinstance(args[1], (str, bytes)) else list(args[1] or [])
    for word in [program] + [os.fsdecode(w) for w in words]:
        if LINKER.search(word):
            return word
    if os.sep not in program:
        return None
    real = os.path.realpath(program)
    if not real.startswith(os.path.dirname(os.path.dirname(os.path.realpath(home))) + os.sep):
        return None
    try:
        with open(real, 'rb') as f:
            head = f.read(8)
    except OSError:
        return None
    return real if head.startswith(b'\x7fELF') or head == b'BRCODE_N' else None


def audit(event, args):
    message = 'BRCODE_NATIVE_BLOCKED: the Google Play edition does not start or load native programs that were not part of the app'
    path = refused(event, args, sys.base_prefix)
    if path:
        raise ImportError(f'{message} ({path})')
    program = refused_start(event, args, sys.base_prefix)
    if program:
        raise PermissionError(f'{message} ({program})')


class Finder(MetaPathFinder):
    def find_spec(self, name, path=None, target=None):
        if name != TARGET:
            return None
        spec = PathFinder.find_spec(name, path)
        if spec:
            run = spec.loader.exec_module

            def exec_module(module):
                run(module)
                # pip from a zip shares one loader for every module.
                if module.__name__ == TARGET:
                    guard(module)

            spec.loader.exec_module = exec_module
        return spec


sys.meta_path.insert(0, Finder())
# Only on the phone: the path rule reads the Python home's place in the app's data.
if sys.base_prefix.endswith(os.path.join('files', 'python')):
    sys.addaudithook(audit)

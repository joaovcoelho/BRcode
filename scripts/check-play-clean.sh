#!/bin/bash
# Fails if a play-flavor APK or AAB carries what Google Play must not get: the native loader and its
# libraries, full-only assets and addresses, the APK installer, a library for another ABI than arm64,
# or a 64-bit ELF file (also inside an asset zip) that is not aligned for 16 KB pages.
# Usage: scripts/check-play-clean.sh <path-to-play-apk-or-aab>
set -euo pipefail
package="${1:?usage: check-play-clean.sh <play-apk-or-aab>}"

# aapt2 reads the binary manifest of an APK. An AAB's manifest is protobuf, with the names in plain text.
permissions=""
if ! unzip -l "$package" BundleConfig.pb >/dev/null 2>&1; then
  sdk="${ANDROID_HOME:-${ANDROID_SDK_ROOT:-$HOME/Library/Android/sdk}}"
  aapt2=$(ls "$sdk"/build-tools/*/aapt2 2>/dev/null | sort -V | tail -1)
  [ -n "$aapt2" ] || { echo "aapt2 not found under $sdk/build-tools"; exit 1; }
  permissions=$("$aapt2" dump permissions "$package")
fi

PERMISSIONS="$permissions" python3 -I - "$package" <<'PY'
import io, os, re, struct, sys, zipfile

apk = zipfile.ZipFile(sys.argv[1])
bundle = 'BundleConfig.pb' in apk.namelist()
kind = 'AAB' if bundle else 'APK'
problems = []


def alignment(data):
    """The smallest PT_LOAD alignment of a 64-bit little-endian ELF file, else None."""
    if data[:6] != b'\x7fELF\x02\x01':
        return None
    offset, = struct.unpack_from('<Q', data, 32)
    size, count = struct.unpack_from('<HH', data, 54)
    loads = [struct.unpack_from('<Q', data, at + 48)[0]
             for at in range(offset, offset + size * count, size)
             if struct.unpack_from('<I', data, at)[0] == 1]
    return min(loads) if loads else None


def walk(archive, prefix=''):
    for item in archive.infolist():
        data = archive.read(item)
        path = prefix + item.filename
        found = alignment(data)
        if found is not None and found < 16384:
            problems.append(f'{path} is aligned to {found} bytes, 16 KB pages need 16384')
        if item.filename.endswith(('.zip', '.whl')):
            walk(zipfile.ZipFile(io.BytesIO(data)), path + '!')


walk(apk)

for name in apk.namelist():
    if name.endswith('/'):
        continue
    path = name.removeprefix('base/')
    for part in ('libbrexec', 'ld-musl', 'libpython3.13_musl', 'python-musl/', 'alpine-boot/', 'glibc-unpack'):
        if part in path:
            problems.append(f'holds {name}')
    if path.startswith('lib/') and not path.startswith('lib/arm64-v8a/'):
        problems.append(f'holds {name}: play is arm64 only')
    if path.startswith('assets/') and path.endswith(('.js', '.cjs', '.py', '.bundle')):
        for host in re.findall(rb'(?:deb|snapshot)\.debian\.org', apk.read(name))[:1]:
            problems.append(f'{name} holds the address {host.decode()}')
    # The play FlavorSupport is a stub: loader and installer class names must be absent from the dex.
    if path.endswith('.dex') and re.search(rb'libbrexec|brexecMain|BrexecLoader|UpdateInstaller|UpdateInstallReceiver', apk.read(name)):
        problems.append(f'{name} references the loader or the update installer')

manifest = apk.read('base/manifest/AndroidManifest.xml').decode('latin-1') if bundle else os.environ['PERMISSIONS']
if 'REQUEST_INSTALL_PACKAGES' in manifest:
    problems.append('requests REQUEST_INSTALL_PACKAGES')

for problem in problems:
    print(f'play {kind}: {problem}')
if problems:
    sys.exit(1)
print(f'play {kind} is clean')
PY

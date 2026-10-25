# shellcheck shell=bash
#
# Copyright (c) 2026 João Vitor Coelho
# Licensed under the Business Source License 1.1 (BSL 1.1).
# See LICENSE file for details.
#
# npm and pip journey, sourced after 30-python.sh (reuses term_wait / term_run / term_text).
# The npm and pip shell functions run npm-cli.js and brcode-pip.py through node and python
# (W^X); pip needs the network, so its wait is longer than term_wait's.

term_run 'npm --version; echo npm-rc=$?'
term_wait '^npm-rc=0$'
term_run 'npx --version; echo npx-rc=$?'
term_wait '^npx-rc=0$'
# pip is preinstalled at first launch: python -m pip works before the pip function ever ran.
term_run 'python -m pip --version; echo pipm-rc=$?'
term_wait '^pipm-rc=0$'
term_run 'pip install six==1.17.0 && python -c "import six; print(six.__version__)"'
for _ in $(seq 1 120); do
  term_text > "$OUT/terminal.txt"
  grep -q '^1\.17\.0$' "$OUT/terminal.txt" && break
  sleep 1
done
grep -q '^1\.17\.0$' "$OUT/terminal.txt" || { cat "$OUT/terminal.txt" >&2; die "pip install six did not print 1.17.0"; }
shot npm-pip
log "npm-pip: npm and npx run, pip installed six 1.17.0"

# full flavor on arm64: python is the musl 3.13, so pip takes a PyPI musllinux wheel with native code
# (msgpack) and it imports; the bionic 3.14 stays as python3.14.
term_run 'python3.14 -c "print(314)"; pip install -q --only-binary=:all: msgpack && python -c "import sys, msgpack; print(sys.version_info[:2] == (3, 13) and msgpack.unpackb(msgpack.packb(313)))"'
for _ in $(seq 1 120); do
  term_text > "$OUT/terminal.txt"
  grep -q '^313$' "$OUT/terminal.txt" && break
  sleep 1
done
grep -q '^314$' "$OUT/terminal.txt" && grep -q '^313$' "$OUT/terminal.txt" ||
  { cat "$OUT/terminal.txt" >&2; die "musl python 3.13 + musllinux wheel or bionic python3.14 failed"; }
log "npm-pip: musl python 3.13 imported a native musllinux wheel; python3.14 runs"

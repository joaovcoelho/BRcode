# shellcheck shell=bash
#
# Copyright (c) 2026 João Vitor Coelho
# Licensed under the Business Source License 1.1 (BSL 1.1).
# See LICENSE file for details.
#
# Python journey, sourced after 20-run.sh (reuses tap_ui / term_wait / term_run / term_text).
# Opens demo/main.py from the explorer and taps Run: CPython for Android must print through
# the PTY (not logcat). Then imports the native ssl/sqlite3/json modules from the terminal.

tap_ui 'content-desc="Files"'
tap_ui 'content-desc="Collapse Folders"'
tap_ui 'text="demo"'
tap_ui 'text="main.py"'
tap_ui 'resource-id="run-active"'
term_wait '^hello from python$'
shot run-main-py
term_run 'python3 -c "import ssl, sqlite3, json; print(ssl.OPENSSL_VERSION, sqlite3.sqlite_version)"'
term_wait '^OpenSSL 3\.[0-9.]* .* 3\.[0-9.]*$'
shot python-ssl-sqlite
log "python: Run printed hello from python; ssl, sqlite3 and json import"

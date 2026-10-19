# shellcheck shell=bash
#
# Copyright (c) 2026 João Vitor Coelho
# Licensed under the Business Source License 1.1 (BSL 1.1).
# See LICENSE file for details.
#
# T2 bundled ripgrep and jq, sourced after 10-terminal.sh (reuses ui_center / term_wait /
# term_run). Restarts the exited shell, checks both versions, pipes JSON through jq and runs
# an rg -n search over the workspace cwd on a file it creates and removes in the same line.

# shellcheck disable=SC2046
adb shell input tap $(ui_center 'resource-id="panel-terminal-restart"')
# The new session gets a fresh emulator; wait for it to replace the exited one's transcript.
for _ in $(seq 1 20); do
  term_text > "$OUT/terminal.txt"
  grep -q '\[exit 3\]' "$OUT/terminal.txt" || break
  sleep 1
done
term_wait ' \$'
term_run 'rg --version'
term_wait '^ripgrep 15\.2\.0'
term_run 'jq --version'
term_wait '^jq-1\.8\.2$'
term_run "echo '{\"a\":1}' | jq .a"
term_wait '^1$'
term_run 'echo rg-needle-$((6*7)) > rg-smoke.txt; rg -n --no-heading needle-42 .; rm -f rg-smoke.txt'
term_wait '^\./rg-smoke\.txt:1:rg-needle-42$'
shot tools-rg-jq
log "tools: rg 15.2.0 and jq 1.8.2 run from the PTY; jq filters stdin, rg -n searches the workspace"

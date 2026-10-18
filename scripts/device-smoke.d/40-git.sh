# shellcheck shell=bash
#
# Copyright (c) 2025 João Vitor Coelho
# Licensed under the Business Source License 1.1 (BSL 1.1).
# See LICENSE file for details.
#
# U4 bundled git, sourced after 20-run.sh (reuses GRANT_DIR, tap_ui, term_wait, term_text).
# Pushes demo/git-smoke.sh into the granted folder and runs it with Run: git init, add, commit
# and log in the workspace mirror, then waits for the command-end sync to bring .git to SAF.

SUBJECT="smoke-commit-$(basename "$OUT")"
cat > "$OUT/git-smoke.sh" <<SH
cd demo || exit 1
rm -rf .git
git --version
git init -q
git add -A
git -c user.name=smoke -c user.email=smoke@example.invalid commit -q -m "$SUBJECT"
git log --oneline | sed 's/^[0-9a-f]* /log: /'
SH
adb push "$OUT/git-smoke.sh" "$GRANT_DIR/demo/git-smoke.sh" > /dev/null
tap_ui 'content-desc="Files"'
tap_ui 'content-desc="Refresh Explorer"'
tap_ui 'content-desc="Collapse Folders"'
tap_ui 'text="demo"'
tap_ui 'text="git-smoke.sh"'
tap_ui 'resource-id="run-active"'
term_wait '^git version 2\.56\.0'
term_wait "^log: $SUBJECT\$"
shot git-commit
# The prompt's OSC 633;D marker syncs the mirror back: .git must reach the user's folder.
for _ in $(seq 1 20); do
  adb shell "[ -f '$GRANT_DIR/demo/.git/HEAD' ]" && break
  sleep 1
done
adb shell "[ -f '$GRANT_DIR/demo/.git/HEAD' ]" || die ".git did not sync to the SAF folder"
log "git: init, add, commit and log in the workspace; .git synced to SAF"

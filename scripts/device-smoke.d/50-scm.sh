# shellcheck shell=bash
#
# Copyright (c) 2025 João Vitor Coelho
# Licensed under the Business Source License 1.1 (BSL 1.1).
# See LICENSE file for details.
#
# U5 SCM view, sourced after 40-git.sh (reuses GRANT_DIR, tap_ui, ui_center, ui_dump, term_wait).
# The SCM view only sees a repo at the workspace root (demo/ is a subfolder with its own repo),
# so a Run first resets the root: no .git, no global identity, a fresh README.md. Then, in the
# view: Initialize, diff README (Back closes it), stage, commit "docs" through the identity
# prompt, see "docs" in the log, .git in the SAF folder, and Discard asking before reverting.

ui_wait() {
  for _ in $(seq 1 15); do
    [ -n "$(ui_center "$1")" ] && return 0
    sleep 1
  done
  ui_dump > "$OUT/ui.xml"
  die "UI never showed: $1 (dump: $OUT/ui.xml)"
}
type_into() {
  tap_ui "$1"
  adb shell input text "$2"
  sleep 1
}

NONCE="scm-$(basename "$OUT")"
cat > "$OUT/scm-reset.sh" <<SH
rm -rf .git
git config --global --unset user.name
git config --global --unset user.email
printf '# workspace\n\n$NONCE\n' > README.md
echo "reset: $NONCE"
SH
adb push "$OUT/scm-reset.sh" "$GRANT_DIR/demo/scm-reset.sh" > /dev/null
tap_ui 'content-desc="Files"'
tap_ui 'content-desc="Refresh Explorer"'
tap_ui 'content-desc="Collapse Folders"'
tap_ui 'text="demo"'
tap_ui 'text="scm-reset.sh"'
tap_ui 'resource-id="run-active"'
term_wait "^reset: $NONCE\$"

tap_ui 'content-desc="Source Control'
ui_wait 'content-desc="Git: Initialize Repository"'
shot scm-no-repo
tap_ui 'content-desc="Git: Initialize Repository"'
ui_wait 'content-desc="Stage README.md"'
# An untracked file diffs against an empty original; Back closes the transient tab.
tap_ui 'content-desc="\? README.md"'
ui_wait 'text="README.md \(Diff\)"'
shot scm-diff
adb shell input keyevent 4
sleep 2
[ -z "$(ui_center 'text="README.md \(Diff\)"')" ] || die "Back did not close the diff tab"

tap_ui 'content-desc="Source Control'
tap_ui 'content-desc="Stage README.md"'
ui_wait 'content-desc="Unstage README.md"'
type_into 'resource-id="scm-message"' docs
tap_ui 'content-desc="Commit"'
# No identity yet: the view asks for one, then commits with it.
ui_wait 'resource-id="scm-email"'
type_into 'resource-id="scm-name"' smoke
type_into 'resource-id="scm-email"' 'smoke@example.invalid'
tap_ui 'content-desc="Commit"'
ui_wait 'text="[0-9a-f]+ docs"'
shot scm-committed
for _ in $(seq 1 10); do
  adb shell "[ -f '$GRANT_DIR/.git/HEAD' ] && [ -f '$GRANT_DIR/.git/refs/heads/main' -o -f '$GRANT_DIR/.git/refs/heads/master' ]" && break
  sleep 1
done
adb shell "[ -f '$GRANT_DIR/.git/HEAD' ]" || die ".git did not sync to the SAF folder"

# Discard must ask first; Cancel keeps the untracked demo/ folder.
tap_ui 'content-desc="Discard demo"'
ui_wait 'text="[^"]*This cannot be undone\.'
shot scm-discard-confirm
tap_ui 'text="(?:Cancel|CANCEL)"'
adb shell "[ -f '$GRANT_DIR/demo/README.md' ]" || die "Cancel on Discard removed demo/"
log "scm: init, diff, stage, identity, commit 'docs' in the log, .git in SAF, discard confirms"

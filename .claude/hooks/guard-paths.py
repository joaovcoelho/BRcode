#!/usr/bin/env python3
# Copyright (c) 2025 João Vitor Coelho
# Licensed under the Business Source License 1.1 (BSL 1.1).
# See LICENSE file for details.
"""PreToolUse guard: file-writing tools may only touch the project, temp dirs,
and this project's Claude memory directory. Everything else is denied."""
import json, os, sys

data = json.load(sys.stdin)
inp = data.get("tool_input") or {}
target = inp.get("file_path") or inp.get("notebook_path")
if not target:
    sys.exit(0)

project = os.path.realpath(os.environ.get("CLAUDE_PROJECT_DIR") or data.get("cwd") or os.getcwd())
# Sessions may start in android/; the guarded root is the git checkout root.
while project != "/" and not os.path.exists(os.path.join(project, ".git")):
    project = os.path.dirname(project)

path = os.path.realpath(os.path.join(data.get("cwd") or os.getcwd(), os.path.expanduser(target)))
home = os.path.expanduser("~")
allowed = [
    project,
    "/tmp", "/private/tmp",
    os.path.realpath(os.environ.get("TMPDIR", "/tmp")),
]

def under(p, root):
    return p == root or p.startswith(root.rstrip("/") + "/")

ok = any(under(path, os.path.realpath(r)) for r in allowed)
# Claude's per-project memory for this checkout (dir name embeds the project path).
mem_root = os.path.join(home, ".claude", "projects")
if under(path, mem_root):
    rel = path[len(mem_root) + 1:].split("/")
    ok = ok or (len(rel) >= 3 and "BRcode" in rel[0] and rel[1] == "memory")

if not ok:
    print(json.dumps({"hookSpecificOutput": {
        "hookEventName": "PreToolUse",
        "permissionDecision": "deny",
        "permissionDecisionReason": f"{path} is outside the BRcode project ({project}); writes are restricted to the project, temp dirs and its Claude memory.",
    }}))
sys.exit(0)

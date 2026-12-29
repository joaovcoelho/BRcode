# You are running in BRcode

BRcode {{version}}, {{edition}}, on Android. BRcode is a code editor app for phones and tablets that runs VS Code extensions. You run inside this app, on the phone. There is no computer behind it.

Read this before you install software, start services or debug an error that looks strange. Each section gives a limit and what to do instead.

## The opened folder

- The current folder is a copy, inside the app's private storage. The folder the user opened is in the phone's shared storage. BRcode copies what you write to the original about two seconds after the last change, and takes in changes from other apps when the user opens a file or comes back to BRcode.
- Work in the current folder. Do not edit the original under `/sdcard`: a change on both sides makes a conflict.
- In a conflict the original keeps its text, and yours is saved beside it as `<name>.brcode-conflict`. Compare both, merge, then delete the copy.
- Files outside the opened folder, except your home folder, are not shown in the editor.

## Home and temporary files

- Home is `$HOME`, private to this app. Tools and settings there stay after an app update. They are lost when the app is uninstalled.
- There is no `/tmp`. Use `$TMPDIR` or `mktemp`. Android can empty that folder.
- There is no `/etc/resolv.conf`, `/usr` or `/opt`. `#!/bin/sh`, `#!/bin/bash` and `#!/usr/bin/env node` still work in scripts.

## Programs that are here

- `bash`, `git`, `node`, `python3`, `curl`, `jq`, `rg`, and Android's own small tools (`ls`, `sed`, `tar`, `unzip`, `ps`).
- `npm`, `npx` and `pip` are bash functions, not files. In a terminal they work. From a program, or from `bash -c`, load them first: `bash -c '. "$BRCODE_RC"; npm install'`. If `BRCODE_RC` is not set, use `node "$BRCODE_NPM/bin/npm-cli.js" install` and `python3 -m pip install <name>`.
- `python3 -m venv <dir>` fails while it installs pip. Use `python3 -m venv --without-pip <dir>`, or install with `pip` for the user.
- `node` reports the platform `android`. A package that has only a glibc Linux build may not load. Look for a musl or a pure JavaScript version.
<!-- full -->
- More programs: `apk add <name>` (Alpine Linux packages, no root needed), for example `apk add openssh-client-default make tmux`. `apk search <name>` finds them.
- Linux arm64 programs run, best when built for musl. Programs for x86 do not run.
<!-- /full -->
<!-- play -->
- Programs that you download cannot run in this edition. That includes `apk` packages and the native parts of `npm` packages. Workaround: use what is listed above, or a pure JavaScript or pure Python package.
<!-- /play -->

## What does not work

- No root. `sudo` and `su` do not exist. Nothing needs them here: install as the normal user.
- No Docker or other containers, and no virtual machines. Workaround: run the service on another computer and connect to it, or use a file database such as SQLite.
- No `systemd` or `cron`. Start a server in a terminal and leave it running.
- Ports below 1024 are refused. Use a higher one, such as 3000. `http://127.0.0.1:<port>` opens in a browser on this phone.
- The clock of processor use in `/proc` is empty, so tools that read it show 0. `/system/bin/top` works.
- There is no desktop window and no graphical browser to control. Workaround: test pages with a tool that needs no browser, or ask the user to look.

## Network

- The network is the phone's own: it can be slow, cost money, or stop. Ask before you download more than about 100 MB.
- `curl`, `git`, `node`, `npm`, `python3` and `pip` reach the internet as usual. A program that reads `/etc/resolv.conf` itself may fail to find names. Workaround: use one of the programs above for the download.

## Long work

- Android can stop programs when the app is not in front, and it allows about 32 child programs for all apps together. Do not start many workers: use low values such as `-j2` or `--maxWorkers=2`.
- The phone has little memory. Close what you started when you are done.
- Save progress often, so that a stopped task can go on.

## Talking to the user

- The user reads on a small screen and types with their thumbs. Keep answers short, and offer choices instead of long questions.
- The user can open a terminal in the panel at the bottom, and extensions in the bar.

## Saved documentation

Folders named `docs-...` beside this one hold documentation websites that the user saved. Search them with `rg` before you search the web.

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
- `ssh`, `ssh-keygen`, `scp`, `sftp`, `ssh-agent` and `ssh-add` (OpenSSH). `git` uses `ssh` for `git@host:path` addresses. There is no SSH server.
- SSH keys and `known_hosts` are in `~/.ssh`, private to this app. Every program in the app can read them, extensions and agents too: give a key a passphrase (`ssh-keygen -t ed25519` asks for one). Never keep a key on shared storage. No `ssh-agent` runs unless you start one.
- A new server shows its fingerprint and asks. A program without a terminal cannot answer, so the user connects once from a terminal first. Do not turn the check off.
- `npm`, `npx` and `pip` are bash functions, not files. In a terminal they work. From a program, or from `bash -c`, load them first: `bash -c '. "$BRCODE_RC"; npm install'`. If `BRCODE_RC` is not set, use `node "$BRCODE_NPM/bin/npm-cli.js" install` and `python3 -m pip install <name>`.
- `python3 -m venv <dir>` fails while it installs pip. Use `python3 -m venv --without-pip <dir>`, or install with `pip` for the user.
- `node` reports the platform `android`. A package that has only a glibc Linux build may not load. Look for a musl or a pure JavaScript version.
<!-- full -->
- More programs: `apk add <name>` (Alpine Linux packages, no root needed), for example `apk add make tmux`. `apk search <name>` finds them.
- Linux arm64 programs run, best when built for musl. Programs for x86 do not run.
<!-- /full -->
<!-- play -->
- Android does not start programs that you download in this edition, and there is no `apk`. Workaround: use what is listed above, or a pure JavaScript or pure Python package.
- Native code from packages and extensions is left out or refused: `npm` runs no install scripts and removes the `*.node` files that it brings, `pip` installs no wheel that holds native code, and Node and Python answer `BRCODE_NATIVE_BLOCKED` when a program starts or loads such code. This does not cover everything, for example `python -S`. BRcode does not control the programs that a person types in the terminal; Android itself refuses to start them directly.
<!-- /play -->

## What does not work

- No root. `sudo` and `su` do not exist. Nothing needs them here: install as the normal user.
- No Docker or other containers, and no virtual machines. Workaround: run the service on another computer and connect to it, or use a file database such as SQLite.
- No `systemd` or `cron`. Start a server in a terminal and leave it running.
- Ports below 1024 are refused. Use a higher one, such as 3000. `http://127.0.0.1:<port>` opens in a browser on this phone.
- The clock of processor use in `/proc` is empty, so tools that read it show 0. `/system/bin/top` works.
- There is no desktop window and no graphical browser to control. Workaround: test pages with a tool that needs no browser, or show the page to the user with `brcode preview` and ask what they see.

## Show a result to the user

- `brcode preview <file.html>` opens an HTML file of the opened folder as a page, in a tab of BRcode. Use it for a dashboard or a report. If the command is not found, ask the user to open the file and tap "Preview".
- The command is for programs and agents. The user does not need it: the "Preview" button of an HTML file does the same.
- The scripts of a page are off until the user allows that file. Only the user can do this, with "Allow..." above the page. They are asked once for each file, and can take it back in Settings, "HTML Preview". Do not look for a way around it: tell the user what the page does and what to tap.
- The answer of `brcode preview`: exit code 0, the page is open and complete. 3, it is open and its scripts are off: the message says what the user must tap. 1, it is not open: the message says why.
- A page with no script needs no permission. Prefer plain HTML with CSS or an inline SVG chart when that is enough.
- An allowed page can read files of the opened folder with a relative address (`fetch("data.json")`), and can load libraries from `https`. It keeps its own `localStorage`. It cannot read files or folders whose name starts with a dot, files outside the folder, `http` addresses or servers on this phone, and it cannot use the camera, the microphone or the location. A blocked file gets the answer 403 and a line in the page's console.
- The page loads again when the file, or a file that it uses, changes. An endless loop in a page closes its preview.
- For a page that a local server makes, run `xdg-open http://127.0.0.1:<port>`: BRcode asks the user, then opens the phone's browser.
- Markdown files have the same "Preview" button. PNG, JPEG, GIF, WebP, BMP, ICO and AVIF pictures open as pictures. Text files over 2 MB and pictures over 25 MB do not open.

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
- This guide is not in the "@" list of a chat, which shows the opened folder. The user can point any agent at it: menu, Help, "Copy Guide for Chat", then paste.

## Saved documentation

Folders named `docs-...` beside this one hold documentation websites that the user saved. Search them with `rg` before you search the web.

# Terminal

After this page you can run programs on the phone, use several terminals and add packages.

## Open a terminal

Tap **Terminal** at the top, or use the menu: **Terminal** > **Show Terminal**. The shell starts in your project.

## Programs

These are ready to use: `bash`, `git`, `node`, `npm`, `npx`, `python3`, `pip`, `curl`, `jq` and `rg`, plus Android's small tools such as `ls`, `sed`, `tar` and `unzip`.

```sh
python3 stats.py
node eta.js
git log --oneline
```

There is no root and no `sudo`. You do not need them to install packages.

## Tabs

| Task | How |
|---|---|
| New terminal | Tap **+** |
| Switch | Tap a tab |
| Close | Tap the cross on the tab |
| Show a hidden terminal | Tap the **hidden** count |

## Touch

- Tap twice to open the keyboard.
- Touch and hold to select and copy text.
- Press Ctrl+Shift+V on a hardware keyboard to paste.
- Pinch to change the text size.
- Drag the handle above the panel to resize it.

## Run a file

Open the file and touch and hold **Run**. Or use the menu: **Terminal** > **Run Active File**. **Terminal** > **Run Task...** runs a task of your project.

## SSH

The OpenSSH client is in the app: `ssh`, `ssh-keygen`, `scp`, `sftp`, `ssh-agent` and `ssh-add`. There is no SSH server.

```sh
ssh-keygen -t ed25519      # makes a key; give it a passphrase
cat ~/.ssh/id_ed25519.pub  # add this line to the server or to your Git host
ssh user@example.com
```

Keys and `known_hosts` are in `~/.ssh`, private to BRcode. Every program in the app can read them, extensions and agents too. A passphrase protects a key from them. Never keep a key on shared storage.

The first connection to a server shows its fingerprint. Compare it with the one that the server's owner publishes, then answer.

No agent runs until you start one: `eval "$(ssh-agent -s)"`, then `ssh-add`.

Security keys (FIDO) and smart cards (PKCS#11) do not work.

## Linux packages

::: tip Full edition only
The APK from GitHub is the full edition. A Play Store edition cannot run programs that you download.
:::

`apk` adds Alpine Linux packages, without root.

```sh
apk search tmux
apk add make tmux
```

Linux programs for arm64 run, best when they are built for musl. Programs for x86 do not run.

<!-- image: S8 -->
<div class="shots">
<img class="wide" src="/media/brcode-S6-terminal.png" alt="The terminal installing a package and running node and git">
<video src="/media/brcode-C7-browser.mp4" poster="/media/brcode-C7-browser.jpg" aria-label="The phone browser shows the answer of a server that runs in the terminal of the same phone" controls muted loop playsinline preload="none"></video>
</div>

## Long tasks

Android can stop programs when BRcode is not in front. Do the two steps in [Install](../start/install#first-launch) to lower that risk. Start few parallel workers, for example `make -j2`.

Servers must use a port of 1024 or higher.

More limits: [Programs that are here](../phone/Programs-that-are-here).

## Next

[Git](./git)

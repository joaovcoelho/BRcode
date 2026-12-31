# Known limits

This page lets you check what BRcode cannot (yet) do before you depend heavily on it. But features shall be always evolving, so keep checking this kkkk

## Missing

| Part | State |
|---|---|
| Debugger | None. No breakpoints or stepping. |
| Notebooks | None |
| PDF files over 50 MB | Do not open |
| PDF files with Android System WebView older than 113 | Do not open |
| iPhone and iPad | No version |
| Google Play | Not published |
| GitHub sign-in | None built in |
| Folders on a remote machine (SSH) | Do not open. Terminals do. |
| SSH server, security keys, smart cards | Not included |
| SSH host keys from DNS (`VerifyHostKeyDNS`) | Not read |
| Pull and push buttons | None. Use the terminal. |
| Docker, root, x86 programs | Do not work |

## Not tested yet

- A physical phone or tablet. Checks run on an Android 14 emulator.
- A real physical keyboard. BRcode was checked with a simulated Bluetooth keyboard. Chinese, Japanese and Korean typing on one is not tested.
- `git push` and `git pull`.
- A full SSH login. SSH was checked against GitHub's server up to the login.
- `scp`, `sftp` and `git` over SSH.
- A named language server, such as one for Python or Rust.
- Agents that work in parallel on real tasks.
- Agents in the background on a physical phone, also with the screen off.
- TalkBack. Do not count on full screen reader support.

## Limits of the phone

These pages come from the guide that BRcode gives to agents:

- [The opened folder](../phone/The-opened-folder)
- [Home and temporary files](../phone/Home-and-temporary-files)
- [Programs that are here](../phone/Programs-that-are-here)
- [What does not work](../phone/What-does-not-work)
- [Show a result to the user](../phone/Show-a-result-to-the-user)
- [Network](../phone/Network)
- [Long work](../phone/Long-work)

## Editions

The APK on GitHub is the full edition. A Play Store edition cannot run programs that you download, such as `apk` packages.

## Found another limit?

See [Contribute](./contribute).

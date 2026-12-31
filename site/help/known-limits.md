# Known limits

This page lets you check what BRcode cannot do before you depend on it.

## Missing

| Part | State |
|---|---|
| Debugger | None. No breakpoints or stepping. |
| Notebooks | None |
| PDF preview | None |
| iPhone and iPad | No version |
| Google Play | Not published |
| GitHub sign-in | None built in |
| SSH setup screen and key import | None. Use `ssh-keygen` in the terminal. |
| SSH server, security keys, smart cards | Not included |
| SSH host keys from DNS (`VerifyHostKeyDNS`) | Not read |
| Pull and push buttons | None. Use the terminal. |
| Docker, root, x86 programs | Do not work |

## Not tested yet

- A physical phone or tablet. Checks run on an Android 14 emulator.
- `git push` and `git pull`.
- `ssh`, `scp`, `sftp` and `git` over SSH on a physical device.
- A named language server, such as one for Python or Rust.
- Agents that work in parallel on real tasks.
- Sessions that continue with the screen off, on a real device.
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

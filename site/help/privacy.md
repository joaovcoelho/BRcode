# Privacy Policy

After this page you know what BRcode keeps on your device, what leaves it and when, and how to delete it.

Last updated: 2026-12-30

## In short

- BRcode has no account. You do not sign up to use it.
- BRcode has no telemetry. It sends no usage data to its authors.
- Your files, settings and installed tools stay on your device, unless you or a tool you run sends them.

## What goes out, and when

| When | Where | How to control it |
|---|---|---|
| Full edition, at each start | GitHub, to read the list of BRcode releases | Set **Update: Mode** to `manual` or `none` |
| Full edition, when you check for updates or update | GitHub | You start it |
| You use the Marketplace tab, or open the Extensions view after you allowed it | Open VSX (or the registry that you set), for searches, pictures, downloads and update checks | BRcode asks first. **Marketplace: Stay Offline** stops it |
| You ask to load the pictures of an extension's page | The servers that hold the pictures | You start it |
| You use git with a remote, `pip` or `npm` | The server of the remote or of the package | You start it |
| Full edition: you add glibc support or a package, or an extension's program fails and BRcode looks for another build | Debian, Alpine, Open VSX or the extension's download server | |
| You allow the scripts of an HTML page | The `https` addresses that the page asks for | The permission is per file, and you can take it back |

The Google Play edition is updated by Google Play. It does not ask GitHub for releases.

Extensions, agents and programs that you install or run connect on their own terms, to their own providers. What they read, your files included, can go to those providers. Read their privacy policies. BRcode sets the VS Code telemetry level to `off` by default; an extension decides whether it follows it.

Each service that BRcode or your tools connect to sees what any internet connection shows, such as your IP address.

## What stays on your device

- A working copy of each folder that you open, in the app's private storage. BRcode writes your changes back to the folder that you picked.
- Your settings, installed extensions, and the home folder of the terminal.
- Android backup is off for BRcode.

## How secrets are kept

Secrets that extensions save through VS Code, such as sign-in tokens, are encrypted with a key held in the Android Keystore, in a folder that is not backed up. Files that a tool writes by itself, such as git or SSH settings and keys, stay in the app's private storage as the tool wrote them.

## Delete your data

Uninstall BRcode, or use **Android Settings > Apps > BRcode > Storage > Clear storage**. Both delete the app's private storage. The folders that you picked stay, with the changes that BRcode wrote to them. To delete data that a provider holds, ask that provider.

## Contact

The owner of BRcode on GitHub: [github.com/joaovcoelho](https://github.com/joaovcoelho).

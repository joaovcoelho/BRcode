# Safety

After this page you know what can reach your files and what BRcode sends.

## Who can reach what

| Code | Reaches |
|---|---|
| Extensions, packages, scripts, terminal agents | The same as BRcode: your opened folders, its home folder, the network |
| An HTML page with scripts off | Shows the page. Its scripts do not run. |
| An allowed HTML page | Files of the opened folder, `https` addresses. See [Previews](../use/previews). |

The authors of BRcode do not review third-party extensions or packages. An extension you trust can change for the worse in an update.

## Restricted mode

A folder starts in restricted mode. Extensions that run code do not start, and page scripts stay off. Trust a folder only if you trust where it came from. See [Extensions](../use/extensions#restricted-mode-and-trust).

Restricted mode does not stop what you run in the terminal or with **Run**.

## What BRcode sends

BRcode has no telemetry. It sends no usage data to its authors.

It connects to other services. The main cases:

| When | Where | How to control it |
|---|---|---|
| Each start (full edition) | GitHub, to look for a new release | Set **Update: Mode** to `manual` or `none` |
| You use the Marketplace tab | Open VSX | BRcode asks first |
| You open the Extensions view after you allowed it | Open VSX, to check for updates | **Marketplace: Stay Offline** in the command palette |
| You install glibc support or a package | The package's servers | You start it |

Extensions, agents and pages that you allow connect on their own terms. What an agent reads can go to its provider.

## Errors

If something crashes, you can choose to export an error log for a GitHub issue. Nothing is sent by itself. Read the log before you share it.

## Protect your work

- Use git, and keep a copy outside the phone. BRcode syncs a copy of your folder; it is not a backup.
- Uninstalling BRcode deletes its home folder, with the tools and settings in it.
- Check the `.sha256` of an APK before you install it.

## No warranty

BRcode is provided as is. Read the [Terms of Use](https://github.com/joaovcoelho/BRcode/blob/main/TERMS.md).

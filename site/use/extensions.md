---
title: VS Code extensions on Android
description: Install compatible VS Code extensions from Open VSX or VSIX files in BRcode, using VS Code's extension host built from source on Android.
---

# Extensions

After this page you can install VS Code extensions and fix the usual reasons they do not start.

BRcode runs VS Code extensions with VS Code's own extension host. It gets them from [Open VSX](https://open-vsx.org), not from Microsoft's Marketplace.

## Install from Open VSX

1. Tap **Extensions** in the activity bar.
2. Tap the **Marketplace** tab.
3. The first time, BRcode asks to connect. Tap **Allow**, or **Stay offline**.
4. Search, and tap an extension to read about it.
5. Tap **Install**, then confirm.

The confirmation warns you when the publisher is not verified.

<!-- image: S2 -->
<div class="shots">
<img src="/media/brcode-S7-extension.png" alt="A VS Code extension from Open VSX">
<video src="/media/brcode-C4-extension.mp4" poster="/media/brcode-C4-extension.jpg" aria-label="An extension is found on Open VSX and its pet walks on the phone" controls muted loop playsinline preload="none"></video>
</div>

## Install a .vsix file

On the **Installed** tab, tap **Install from VSIX** (the plus) and pick the file.

## Manage

On the **Installed** tab, open **More actions** on a row to disable, enable or uninstall it.

## Restricted mode and trust

A folder starts in restricted mode. Extensions that run code do not start there, and HTML scripts stay off.

To trust a folder, do one of these:

- Tap **Trust this folder** in the **Extension Views** side bar.
- Run **Workspaces: Trust This Folder** from the command palette.

To go back, run **Workspaces: Restrict This Folder**.

::: warning
An extension runs with the same access as BRcode, including your files and the network. Trust a folder and install an extension only when you trust the source.
:::

## Why some do not work

Being able to install an extension does not mean that it works here.

| Reason | What to do |
|---|---|
| The folder is in restricted mode | Trust the folder |
| It ships a program built for glibc | Accept the action that BRcode offers in its message, if there is one |
| It ships programs for x86 only | It cannot run |
| It needs a debugger or notebooks | BRcode has neither |
| It uses a part of VS Code that BRcode lacks | It may not work |

After an install or a change, **Developer: Restart Extension Host** in the command palette can help.

## Next

[Themes and settings](./themes-settings)

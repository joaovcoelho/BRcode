# Editor

After this page you can open, edit, find and save files.

The editor is Monaco, the editor that VS Code uses.

## Open a file

- Tap it in the Explorer.
- Or tap the search box in the title bar, and type part of the name.

## Files and folders

At the top of the Explorer are **New File**, **New Folder**, **Refresh Explorer** and **Collapse Folders**.

Touch and hold a file or folder, then lift your finger, to get more actions: **New File...**, **New Folder...**, **Cut**, **Copy**, **Paste**, **Copy Relative Path**, **Rename...** and **Delete**.

To move a file, touch and hold it, then drag it onto a folder.

## Tabs

Each open file has a tab. Touch and hold a tab to close it, close the others, copy its path or show it in the Explorer.

## Save

Auto save is on. To change it, open **Settings** and set **Files: Auto Save**.

| Value | When BRcode saves |
|---|---|
| `afterDelay` | About one second after you stop typing |
| `onFocusChange` | When you switch tabs or leave the app |
| `off` | Only when you choose **File** > **Save** |

## Find and move around

| Task | Menu path |
|---|---|
| Find in this file | **Edit** > **Find** |
| Replace | **Edit** > **Replace** |
| Search all files | **Edit** > **Find in Files** (see [Search and replace](./search)) |
| Go to a line | **Go** > **Go to Line/Column...** |
| Go to a symbol | **Go** > **Go to Symbol in Editor...** |

The **View** menu has **Word Wrap**, **Minimap** and the editor font size.

## Code help

Syntax colors work without extensions. Completion, hover, go to definition, errors, rename and formatting need an extension that provides them for your language.

BRcode ships no language server. Support for a given language extension is not tested yet on a device, so try yours.

## Two files side by side

On a landscape or wide screen, touch and hold a tab and choose **Split Editor**.

<!-- image: S6 -->
<div class="shots">
<img class="wide" src="/media/brcode-S3-tablet.png" alt="A tablet in landscape with the Explorer, two files and the terminal">
</div>

## What is missing

There is no debugger. **Start Debugging** and breakpoints do not debug your program. To run a file, see [Terminal](./terminal).

## Next

[Search and replace](./search)

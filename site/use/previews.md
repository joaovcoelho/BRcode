# Previews

After this page you can see Markdown, HTML pages, pictures and PDF files without leaving the app.

## Open a preview

For Markdown and HTML, tap **Preview** above the file. Tap **Source** to go back to the text. Pictures open as pictures.

| File | What you see |
|---|---|
| Markdown | The formatted page |
| HTML | The page, with its styles and pictures from your folder |
| SVG, PNG, JPEG, GIF, WebP, BMP, ICO, AVIF | The picture, with zoom |

Text files over 2 MB and pictures over 25 MB do not open. Zoom with two fingers is not tested yet.

## PDF files

A PDF file opens in a tab. You can zoom, find text and go to a page. For a protected file, type its password.

- The limit is 50 MB.
- Android System WebView must be version 113 or later. The tab says so when yours is older.
- If an installed extension opens PDF files, that extension is used.

## Scripts are off

A page's scripts do not run until you allow that file.

1. Open the preview.
2. Tap **Allow...** above the page.
3. Read the warning.
4. Tap **Allow**.

<!-- image: G4 -->
<div class="shots">
<video src="/media/brcode-C6-allow.mp4" poster="/media/brcode-C6-allow.jpg" aria-label="A page asks for permission, then its chart appears" controls muted loop playsinline preload="none"></video>
</div>

::: warning
An allowed page can read the files of the opened folder and send them to the internet. Allow only pages that you trust.
:::

The permission stays when the file changes. To take it back, tap **Revoke** above the page, or open **Settings** and find **Pages that may run scripts**.

In restricted mode, the bar shows **Trust this folder** first. See [Extensions](./extensions#restricted-mode-and-trust).

## What an allowed page can do

| Can | Cannot |
|---|---|
| Read files of the folder with a relative address | Read files or folders that start with a dot |
| Load libraries over `https` | Load `http` addresses or servers on the phone |
| Keep its own `localStorage` | Use the camera, microphone or location |

## Open a page from the terminal

```sh
brcode preview dashboard.html
```

| Exit code | Meaning |
|---|---|
| 0 | The page is open and complete |
| 3 | The page is open and its scripts are off |
| 1 | The page is not open; the message says why |
| 2 | No file was named |

The command cannot allow scripts. Only you can.

<!-- image: S4 -->

## Pages from a local server

Run `xdg-open http://127.0.0.1:3000` in the terminal. BRcode asks you, then opens the phone's browser.

## Next

[Extensions](./extensions)

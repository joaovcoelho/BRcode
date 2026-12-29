# Themes and settings

After this page you can change the colors, the text size and how BRcode behaves.

## Change the theme

Use the menu: **File** > **Color Theme**. BRcode has VS Code's built-in themes, dark and light. **Dark 2026** is the default. Themes that you install as extensions are not in the list yet.

<!-- image: THEMES -->
<div class="shots">
<img class="wide" src="/media/brcode-S10-themes.png" alt="The same file in a dark and in a light theme, on a phone held sideways">
<img src="/media/brcode-S1-keys-light.png" alt="The editor and the key bar in the light theme">
</div>

## Open Settings

Use the menu: **File** > **Settings**. Type in **Search settings** to find one.

BRcode uses VS Code's setting names. To edit the file by hand, tap **{ }** (Edit in settings.json).

## Common settings

| Setting | Name in the file |
|---|---|
| Editor: Font Size | `editor.fontSize` |
| Editor: Word Wrap | `editor.wordWrap` |
| Files: Auto Save | `files.autoSave` |
| Terminal › Integrated: Font Size | `terminal.integrated.fontSize` |
| Open keyboard with | `brcode.keyboard.openOn` |

```json
{
  "editor.fontSize": 16,
  "files.autoSave": "afterDelay",
  "brcode.keyboard.openOn": "singleTap"
}
```

## Zoom

**View** > **Zoom In** and **Zoom Out** change the size of the app's text. **Reset Zoom** puts it back.

## Other things you can change

| Task | Where |
|---|---|
| Keys of the key bar | Command palette: **Customize Extra Keys** |
| Items of the status bar | **View** > **Status Bar Items...** |
| Pages that may run scripts | **Settings**, **Pages that may run scripts** |
| Check for a new version | **Settings**, **Check for updates** |
| Licenses of the parts BRcode uses | **Help** > **Open Source Licenses** |

## Next

[Agents](../agents/overview)

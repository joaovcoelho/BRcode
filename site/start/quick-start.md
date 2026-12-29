# Quick start

After this page you have written a program, run it, and committed it, all on the phone.

<!-- image: G1 -->
<div class="shots">
<video src="/media/brcode-C2-thumbs.mp4" poster="/media/brcode-C2-thumbs.jpg" aria-label="Ctrl and c stop a loop in the terminal, then a word is changed and the file runs" controls muted loop playsinline preload="none"></video>
</div>

## 1. Make a folder

On the start screen, tap **Create folder**. In the Android picker, make a new folder, then tap **Use this folder**. To work on files you already have, tap **Open folder** instead.

BRcode works on a copy of the folder inside the app and syncs it with the original.

## 2. Make a file

Tap **Files** at the top left. In the Explorer, tap **New File** and name it `hello.py`.

## 3. Write code

Tap twice in the editor to open the keyboard. Type:

```python
for stop in ["Home", "Market", "Office"]:
    print(stop)
```

## 4. Save

You do not have to do anything. Auto save writes the file about one second after you stop typing. The status bar shows **Saved**.

## 5. Run

Touch and hold the **Run** button at the top. A terminal opens and runs the file.

A short tap opens the run menu instead. Choose **Run File** there. Run works with `.js`, `.mjs`, `.cjs`, `.ts`, `.mts`, `.cts`, `.py` and `.sh` files.

## 6. Read the output

The terminal panel shows the three names. Drag the handle above the panel to make it taller.

<!-- image: S1 -->
<div class="shots">
<img src="/media/brcode-S5-run.png" alt="JavaScript code above the terminal with its output">
</div>

## 7. Start a repository

Tap **Source Control** in the activity bar. Tap **Initialize Repository**.

## 8. Commit

1. Tap the stage button (the plus) beside `hello.py`.
2. Type a message.
3. Tap **Commit**.
4. The first time, BRcode asks for your git name and email. Fill them in and tap **Commit** again.

::: tip
The same commit in the terminal is `git add hello.py && git commit -m "First commit"`. Git must know your name and email first.
:::

## Next

[The screen](./screen)

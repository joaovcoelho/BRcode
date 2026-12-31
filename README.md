<img src="docs/brand/icon.svg" width="112" alt="The BRcode logo: the front of a yellow bus on green, with a terminal prompt in its windshield">

# BRcode
### Bus Reinforced Development

BRcode brings VS Code technology *(really)* to mobile devices (phones and tablets). It runs VS Code's own extension host built from source, with the Monaco editor, a native Android interface, a working terminal and very carefully crafted environment so it can indeed work on mobile (Android for now) with about the same experience as on the desktop (current Android SDK versions bring a lot of security measures and Kernel-level constraints that make it quite difficult to have 1:1 port, so there are quite a few procedures in place to make sure the whole ecosystem runs smoothly, and so it REALLY works as I/we expect from such 'mIDE'. Feel free to audit and propose improvements!)

> **"Development reinforced by the reality of metropolitan commuting."**

---

<!-- #region story -->
The **BRcode** project (*BUS Reinforced development*) literally stands for "development reinforced by bus travel". This nomenclature reflects the critical mission of improving the mobile software development experience for people who are constantly commuting in large metropolises.

The central objective is to democratize access to the robustness of a modern IDE on mobile devices—which already possess full hardware capacity to offer an excellent development experience—to everyone who needs it, for whatever reason.

Started building this in December 2025 for myself, and on my spare time. 
A year later, it is alive. Couldn't be happier. 
<!-- #endregion story -->

<details>
<summary><b>Português (Brasil)</b></summary>

<!-- #region historia -->
O projeto **BRcode** (*Bus Reinforced development*) significa, literalmente, "Desenvolvimento reforçado por ônibus". Esta nomenclatura reflete a missão crítica de melhorar a experiência de desenvolvimento de software em ambiente mobile para pessoas que estão, constantemente, em deslocamento em grandes metrópoles.

O objetivo central é democratizar o acesso à robustez de uma IDE moderna em dispositivos móveis — que já possuem plena capacidade de hardware para oferecer uma excelente experiência de desenvolvimento — a todos que dela precisem, por quaisquer razões que sejam.
<!-- #endregion historia -->

</details>

<p align="center">
<img src="./site/public/media/brcode-hero.png" alt="BRcode on a tablet and on a phone: the Explorer, two Python files and the terminal, and code keys on top of the phone keyboard" width="100%">
</p>

**[Documentation](https://joaovcoelho.github.io/BRcode/)** · **[Download](https://github.com/joaovcoelho/BRcode/releases)** · **[Why BRcode](https://joaovcoelho.github.io/BRcode/why)**

---

## The whole loop, on the phone

Ask an agent for something small. Open what it wrote, change a line with your thumb, run it, read the diff, commit. The editor, the terminal, the extensions and the agent run on the device itself. BRcode needs no cloud machine, account or subscription of its own.

Yes, it is REALLY entirely on your hands. I dreamed about this. 
No one made it, then I did. And it is yours to use as weeell! 🙏🙏 🎉 🎉 

<p align="center">
<img src="./site/public/media/brcode-C1-api.gif" alt="An agent writes a small API, the file is opened and changed by hand, then it runs and answers, on a phone" width="400">
<img src="./site/public/media/brcode-C2-thumbs.gif" alt="Ctrl and c stop a loop in the terminal, then a word is changed and the file runs" width="400">
</p>

<p align="center">
<img src="./site/public/media/brcode-S5-run.png" alt="JavaScript code above the terminal with its output" width="240">
<img src="./site/public/media/brcode-S8-commit-a.png" alt="Two changed files, a message and the Commit button" width="240">
<img src="./site/public/media/brcode-S6-terminal.png" alt="The terminal installing a package and running node and git" width="400">
</p>

## Made for your hands

| Touch | What happens |
|---|---|
| The green keys | Esc, Tab, Ctrl, Alt, arrows and symbols sit on top of your keyboard. Tap Ctrl, then a letter |
| Hold **Run** | The open file runs |
| Hold a file | Its menu unfolds beside it. Keep holding and drag to move the file |
| Hold a tab | Close, close others, split, copy the path |
| Hold a button of the bottom bar | Peek at a page. Slide away and you are back |
| Tap twice on code | The keyboard opens. One tap only places the cursor, so reading never costs half the screen |

<p align="center">
<img src="./site/public/media/brcode-C3-tidy.gif" alt="A new folder from the menu of a file, then two files dragged into it" width="240">
<img src="./site/public/media/brcode-S2-tray.png" alt="The menu of a file, open beside the file in the Explorer" width="240">
<img src="./site/public/media/brcode-S9-more-keys.png" alt="A sheet with function keys, navigation, chords and editor actions" width="240">
</p>

## On a tablet, and sideways

Turn the phone, hold a tab and choose **Split Editor**: two files sit side by side. On a tablet, the Explorer, two editors and the terminal share one screen.

<p align="center">
<img src="./site/public/media/brcode-S3-tablet.png" alt="A tablet with the Explorer, two files and the terminal" width="720">
</p>

## Your VS Code extensions and agents

Extensions come from Open VSX or a `.vsix` file and run on VS Code's own extension host, with their views and panels. Not every extension works on a phone, so try the ones you need. Agents have one page: new session, open sessions, your instructions, skills and MCP servers.

<p align="center">
<img src="./site/public/media/brcode-C4-extension.gif" alt="An extension is found on Open VSX, and its pet walks on the phone" width="240">
<img src="./site/public/media/brcode-S7-extension.png" alt="The page of an extension from Open VSX" width="240">
<img src="./site/public/media/brcode-S4-agents.png" alt="The agent page with its sessions beside a conversation, on a tablet" width="400">
</p>

## See the result

Markdown, HTML pages and pictures open in a tab. The scripts of an HTML page stay off until you allow that file.

<p align="center">
<img src="./site/public/media/brcode-C6-allow.gif" alt="A page asks for permission, then its chart appears" width="240">
</p>

An allowed page can read the files of the opened folder and send them to the internet, so allow only pages you trust: you are responsible for what they do. Take the permission back above the page, or in Settings under "HTML Preview". Agents and scripts can open a page with [`brcode preview`](https://joaovcoelho.github.io/BRcode/use/previews); they cannot give the permission.

---

## What works today

| Area | What you get |
|---|---|
| Editor | Tabs, two files side by side, search in files, quick open, command palette, VS Code's themes and settings |
| Extensions | VS Code extensions from Open VSX or a `.vsix` file, with their views and panels |
| Agents | Agent extensions, and agents that run in the terminal |
| Terminal | `bash`, `git`, `node`, `python3`, `npm`, `pip`; more with `apk` in the full edition, without root |
| Git | Changes, diff, stage and commit in Source Control; `clone` over HTTPS in the terminal, where `pull` and `push` are there too but not tested yet |
| Previews | Markdown, HTML, SVG and pictures |
| Not yet | PDF preview, a debugger, iOS |

---

## Documentation

- **[Guide](https://joaovcoelho.github.io/BRcode/):** install, first steps, every feature, and what does not work on a phone.
- **[Technical Design Document (PDF)](./TDD%20-%20BRcode.pdf):** the engineering decisions.
- **[Architecture](./docs/ARCHITECTURE.md)** and **[development](./docs/DEVELOPMENT.md):** how the code is organised, and how to build it.

---

## Technical Architecture

BRcode utilizes a **Headless Core Architecture** to overcome the limitations of mobile environments, decoupling the VS Code logic from Electron.

* **Core Layer:** VS Code's own extension host, built from its source (1.151.1), runs in a separate Node process.
* **UI Layer:** A Native Android interface built with **React Native (Fabric)**, with the Monaco editor in a web view.
* **Native Layer:** Kotlin modules for files, terminals, programs and secrets.

---

## No warranty, use at your own risk

BRcode is an evolving open-source project provided **"as is", with no warranty of any kind**. The authors and contributors accept **no liability** for any damage, including loss of data, code or credentials, arising from its use. Using BRcode means accepting the [Terms of Use](./TERMS.md), which the app also asks for on first launch.

**Extensions and third-party code are your sole responsibility.** Extensions, packages, scripts and AI agents you install run with the same access BRcode has, including your opened folders and the network. Install only from sources you trust, and stay informed even about extensions you know: a trusted extension can be compromised in an update (a supply-chain attack). The authors of BRcode do not review or endorse third-party extensions and have no liability for what they do.

---

## Licensing (BSL 1.1)
BRcode is licensed under the **Business Source License 1.1 (BSL 1.1)**.

* **Free for Non-Production:** Students, hobbyists, and personal use.
* **Free for Small Business:** Entities with **< $5M USD** annual revenue.
* **Commercial License Required:** Entities with **> $5M USD** annual revenue, and anyone who offers BRcode, or a changed version of it, as their own product. Write to [the author](https://github.com/joaovcoelho).
* **Future Open Source:** Each version converts to **GPL 3.0** after 4 years.

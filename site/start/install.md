---
title: Install BRcode on Android
description: Download and install BRcode on an Android phone or tablet, verify the APK, and set up your development environment.
---

# Install BRcode

After this page you have BRcode installed and ready to open a folder.

## What you need

| Item | Requirement |
|---|---|
| Android | 12 or later |
| Processor | 64-bit ARM (arm64) |
| Source | The APK from GitHub. BRcode is not on Google Play. |

::: warning
BRcode is checked on an Android 14 emulator. A check on a physical phone or tablet is not recorded.
:::

This site describes the current code. A feature can be newer than the latest release.

## Download and install

1. Open the [releases page](https://github.com/joaovcoelho/BRcode/releases) on your phone.
2. In the latest release, download the file that ends in `-arm64-v8a.apk`.
3. Download the `.sha256` file with the same name.
4. Check the APK. On a computer that has both files, run:

   ```sh
   sha256sum BRcode-*-arm64-v8a.apk
   ```

5. Compare the result with the text in the `.sha256` file. If they differ, delete the APK.
6. Open the APK. Android asks you to let your browser or file manager install apps. Allow it, then install.

On macOS, use `shasum -a 256` in place of `sha256sum`.

## First launch

1. Read the Terms of Use. Tap **Accept**. **Decline** closes the app.
2. Device Check can open. It lists what Android still needs so that terminal and Run sessions can continue in the background.
3. Tap **Open settings** under an item, change the setting, and come back.
4. Tap **Done**.

| Item | What it means | What to do |
|---|---|---|
| Notifications are off | BRcode shows a notification while sessions run. Without it, Android can stop them. | Allow notifications for BRcode. |
| Battery restrictions are on | Android can pause your agents when the screen is off. | In App info, open Battery and choose Unrestricted. |
| Agents may pause on battery | BRcode keeps the phone awake only while charging. | If you want, tap **Keep awake on battery**. See [Agents in the background](../agents/overview#agents-in-the-background). |

Xiaomi phones also get **Turn on Autostart**, and their battery setting is under Battery saver.

**Don't show again** stops the card from opening at launch. To open it later, use the menu: **Help** > **Device Check**.

## Updates

BRcode asks GitHub for a newer release when it starts. If there is one, a card shows what is new. To turn this off, open **Settings**, search for **Update: Mode** and choose **manual**.

1. Tap **Update**. BRcode downloads the APK and checks its checksum and signature.
2. Confirm the install when Android asks.

To check by hand, open **Settings** and choose **Check for updates**.

## Next

[Quick start](./quick-start)

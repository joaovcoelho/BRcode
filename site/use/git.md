# Git

After this page you can review changes, commit them and clone a repository.

## Source Control view

Tap **Source Control** in the activity bar. It shows your branch, the commits ahead and behind, the changed files and recent commits.

| Task | How |
|---|---|
| Start a repository | Tap **Initialize Repository** |
| See a change | Tap the file to open the comparison |
| Stage a file | Tap the plus beside it |
| Unstage | Tap the minus beside a staged file |
| Discard | Tap the discard button, then confirm |
| Commit | Type a message and tap **Commit** |

<!-- image: S5 -->
<div class="shots">
<img src="/media/brcode-S8-commit-a.png" alt="Two changed files, a message and the Commit button">
<img src="/media/brcode-S8-commit-b.png" alt="The changed line in red and green">
</div>

If no file is staged, **Commit** asks if you want to stage and commit all of them.

::: warning
Discard cannot be undone. It also deletes a new file that git does not track.
:::

## Your name and email

The first commit asks for them. BRcode saves them for every repository in the app.

## Clone, pull and push

The Source Control view has no buttons for these. Use the [terminal](./terminal). Open an empty folder first, then clone into it:

```sh
git clone https://github.com/owner/project.git .
```

| Command | State |
|---|---|
| `git clone` over HTTPS | Checked on the emulator |
| `git pull`, `git push` | Not tested yet |

BRcode has no GitHub sign-in button. To use SSH, make a key in the terminal (see [SSH](./terminal#ssh)), add the public key to your Git host, then clone with the SSH address:

```sh
git clone git@github.com:owner/project.git .
```

Connect to a new host once from the terminal: the Source Control view cannot answer the fingerprint question or ask for a passphrase. The view does not run git in a repository that sets `core.sshCommand`.

## Safety rule

A repository's own config can make git run programs. BRcode does not run git from the Source Control view in such a repository, and tells you which setting caused it.

This check does not cover commands that you type in the terminal.

## Next

[Previews](./previews)

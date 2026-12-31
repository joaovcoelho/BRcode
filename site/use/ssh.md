# SSH

After this page you can open a terminal on another machine and use git over SSH.

`ssh`, `ssh-keygen`, `ssh-agent`, `ssh-add`, `scp` and `sftp` are in the app. There is no SSH server.

## Remote Explorer

Use the menu: **View** > **Remote Explorer**. Or tap the button at the left end of the status bar, then **Show Remote Explorer**. It lists your hosts and keys.

## Add a host

1. Tap **Add New SSH Host**.
2. Type the command that you use to connect, for example `ssh user@example.com -p 22`.
3. Tap the host to open a terminal on it.

The first connection to a server shows its fingerprint. Compare it with the one that the server's owner publishes, then answer.

When the connection is lost, tap **Reconnect** under the terminal.

The menu of a host has **Remove Saved Host Key...** and **Open SSH Configuration File...**.

## Keys

| Task | How |
|---|---|
| Make a key | Tap **New Key**. Answer in the terminal, and give a passphrase. |
| Use a key that you have | Tap **Import Key** and pick the file. Then delete the copy outside BRcode, because other apps can read it. |
| Copy the public key | Tap **Copy Public Key** on the key |
| Add it to a server | In the menu of the host, choose **Add Public Key to Host...** |

For a Git host, copy the public key and paste it on the host's website.

::: warning
Extensions, programs and agents in BRcode can read your SSH keys. Use a passphrase.
:::

Keys and `known_hosts` are in `~/.ssh`, private to BRcode. They are deleted with the app. Never keep a key on shared storage.

No `ssh-agent` runs until you start one: `eval "$(ssh-agent -s)"`, then `ssh-add`.

## Git over SSH

Clone with the SSH address. See [Git](./git#clone-pull-and-push).

## What is not there

- Folders on a remote machine do not open yet. Terminals do.
- Security keys (FIDO) and smart cards (PKCS#11) do not work.
- SSH was checked against GitHub's server up to the login. A full login was not tested.

## Next

[Git](./git)

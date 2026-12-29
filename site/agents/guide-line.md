# What agents know

After this page you can make any agent aware that it runs on a phone.

An agent that assumes a desktop wastes time: there is no root, no Docker and no `/tmp`. BRcode ships a short guide that says what works here.

## How agents find it

BRcode installs the guide as a skill in the app's home folder, where agents that read skills can find it. The skill is named `brcode`.

If you change the guide, a BRcode update does not replace it without asking. A card offers **Keep mine** or **Use new guide**.

## Point an agent at it

Some agents do not load skills, and a chat's "@" list shows only your opened folder.

1. Use the menu: **Help** > **Copy Guide for Chat**.
2. BRcode says **Guide line copied**.
3. Paste the line in the chat and send it.

The line asks the agent to read the guide before it starts.

## Read it yourself

Use the menu: **Help** > **Documentation**. If BRcode says **Agents cannot find this guide**, tap **Install for agents**.

The same facts are on this site under "What works on a phone", for example [What does not work](../phone/What-does-not-work).

## What the guide covers

| Topic | Example |
|---|---|
| The opened folder | Work in the current folder, not the original |
| Programs | What is installed, and how to add more |
| Limits | No root, no containers, no low ports |
| Showing results | `brcode preview` for an HTML report |
| Long work | Use few workers and save often |

## Next

[FAQ](../help/faq)

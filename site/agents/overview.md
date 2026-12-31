# Agents

After this page you know how to run coding agents on the phone and what they can reach.

## Two ways to run an agent

| Way | How | Good for |
|---|---|---|
| Extension | Install it from Open VSX. It gets a view of its own. | Chat and comparisons on the screen |
| Terminal | Install the command-line tool with `npm`, then run it | Tools that have no extension |

The agent program runs on your phone. The model runs where the agent sends its requests: the provider's servers, or [a computer of yours](./local-model).

In the Google Play edition, an agent that needs a native program cannot run on the phone.

Trust the folder first. Extensions that run code do not start in [restricted mode](../use/extensions#restricted-mode-and-trust).

<!-- image: G2 -->
<div class="shots">
<video src="/media/brcode-C1-api.mp4" poster="/media/brcode-C1-api.jpg" aria-label="An agent writes a small API, the file is changed by hand, it runs, answers, and is committed" controls muted loop playsinline preload="none"></video>
</div>

## Several sessions

1. Tap **Agent** in the activity bar.
2. Tap **New session** and pick an agent.
3. Tap **Open Agents Window** at the top of the side bar.

In the window, tap the title to see the list and switch. A session that needs you says so. On a wide screen the list stays beside the conversation.

**More** > **Close session** ends one. BRcode asks first if it may still be working.

<!-- image: S3 -->
<div class="shots">
<img class="wide" src="/media/brcode-S4-agents.png" alt="The list of agent sessions beside a conversation">
</div>

Agents that work on real tasks in parallel are not tested yet. The list holds sessions of extensions, not agents that you run in the terminal.

## Review a change

When an extension offers a comparison with its own answers, BRcode shows them as buttons, such as **Accept** and **Reject**. This is checked with a test extension, not yet with a real agent.

## What an agent can reach

An agent runs with the same access as BRcode:

- your opened folder,
- BRcode's home folder, with your git settings and tools,
- the network.

Keep work you care about in git, and commit before a large task.

## Cost and accounts

BRcode needs no account and no subscription of its own. An agent or its model can need a paid account. The provider's terms and prices apply.

Sign-in and tasks were not checked for every agent. Install one and try a small task first.

## Next

[A model on your computer](./local-model)

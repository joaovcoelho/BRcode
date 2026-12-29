# A model on your computer

After this page you can point Kilo Code on the phone at a model that Ollama serves on your computer.

::: warning
These steps are not tested yet with Ollama. BRcode's local model check used Kilo Code with LM Studio.
:::

You need a computer with [Ollama](https://ollama.com), and a network that joins it to the phone.

## 1. Give the model a long context

Agents send long requests. With a short context, the model loses the task. Make a variant with a longer one. Put these two lines in a file named `Modelfile`:

```text
FROM <model>
PARAMETER num_ctx 16384
```

Then create it on the computer:

```sh
ollama create <model>-16k -f Modelfile
```

A longer context needs more memory on the computer.

## 2. Let the phone reach Ollama

Start Ollama on the computer so that it listens on the network:

```sh
OLLAMA_HOST=0.0.0.0 ollama serve
```

If Ollama already runs as an app or a service, set `OLLAMA_HOST` in its settings and restart it.

::: warning
Ollama asks for no password. Do this only on a network that you trust.
:::

## 3. Set up Kilo Code

1. In BRcode, trust your folder and install **Kilo Code** from the Extensions view.
2. In Kilo Code, open **Settings**, then the **Providers** tab.
3. Choose **Custom provider**.
4. Set the provider ID to `ollama` and the provider API to **OpenAI Compatible**.
5. Set the base URL to `http://<your computer's address>:11434/v1`.
6. Add the model `<model>-16k`.
7. Submit, then pick the model in the chat.

The labels in Kilo Code can change with its version. See [Kilo's Ollama guide](https://kilo.ai/docs/ai-providers/ollama).

## The same as a file

```json
{
  "provider": {
    "ollama": {
      "npm": "@ai-sdk/openai-compatible",
      "options": { "baseURL": "http://<your computer's address>:11434/v1" },
      "models": {
        "<model>-16k": {
          "name": "<model> 16k",
          "tool_call": true,
          "limit": { "context": 16384, "output": 4096 }
        }
      }
    }
  }
}
```

Pick a model that supports tool calls. Without them, an agent cannot edit files or run commands.

## Next

[What agents know](./guide-line)

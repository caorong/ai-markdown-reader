# AI Markdown Reader

[简体中文](README.zh-CN.md)

A plugin for [Orca](https://orca.dev) that lets you read long Markdown files, books and docs chapter by chapter, and think them through with Claude, Codex or another agent. Every question, answer and takeaway is saved beside the file.

![A highlighted passage with an AI discussion beside it](assets/discuss.png)

## Install

```bash
orca plugin install caorong/ai-markdown-reader
```

Orca lists the access it needs and prints the command to approve it.

## Use

1. Open a `.md` file in Orca and switch the view from Source to **AI Reader**. Files named `*.book.md` open in AI Reader by default.
2. Select a passage → **Ask / Discuss** → write → choose a role and an agent → `⌘↵` (`Ctrl+Enter`). Or save it for later and send several together.
   - **Ask** answers your question directly.
   - **Discuss** responds to your idea and asks you one question at a time.
3. Answers appear beside the text. When something is clear to you, write it down with **Add my takeaway**.

## Notes

- Each document gets a `name.notes.md` next to it. The document itself is never changed.
- You can edit the notes by hand; keep the `<!-- md-reader:… -->` lines. Text outside discussions is preserved.
- `.md-reader/` at the workspace root holds requests and answers on their way to the notes. Files older than 7 days are removed; Git ignores the folder.

## Your own roles

Add a Markdown file to `~/.ai-markdown-reader/roles/`, for example `critic.md`:

```markdown
---
name: critic
label: Find the flaw
agent: codex
---
Find the weakest assumption in this passage and say when it fails.
```

`label` and `agent` are optional. A role named `ask` or `discuss` replaces the built-in one.

## Access and privacy

The plugin runs its own code with your account's access. It finds the open file by matching its content against Markdown files in your local Orca workspaces, starts agents, and types one line into an agent's terminal that points to the request file. It has no server and collects nothing; what you send goes to the agent you choose. The agent may ask for permission to write its answer file.

## Languages

The interface follows Orca: Chinese for Chinese, English for everything else. Agents answer in the language you write in.
Each notes file keeps the language it was started in. All text is in `src/strings.ts`.

## Develop

```bash
npm install && npx tsc --noEmit -p . && orca plugin test . && orca plugin check .
```

## License

[MIT](LICENSE). Includes [marked](https://github.com/markedjs/marked) (MIT) and agent marks from [LobeHub Icons](https://github.com/lobehub/lobe-icons) (MIT); the marks belong to their owners.

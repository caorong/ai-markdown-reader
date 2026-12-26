# AI Markdown Reader（AI Markdown 阅读器）

[English](README.md)

一个 [Orca](https://orca.dev) 插件：按章阅读长 Markdown、书和文档，选中原文向 Claude、Codex 等 agent 提问或讨论。问题、回答和你的体悟都会自动保存在文件旁边。

![中文界面](assets/chinese.png)

## 安装

```bash
orca plugin install caorong/ai-markdown-reader
```

Orca 会列出需要的权限，并给出批准命令。

## 使用

1. 在 Orca 里打开 `.md` 文件，把视图从 Source 切到 **AI Reader**。名为 `*.book.md` 的文件默认用 AI Reader 打开。
2. 选中原文 → **提问 / 讨论** → 写下内容 → 选角色和 agent → `⌘↵` 发送。也可以「先存着」，之后一起发。
3. 回答出现在右侧，可以接着聊；想清楚了，点「记为体悟」用自己的话写下来。

## 导读

点「导读」，读长文之前先知道它讲什么。

- agent 通读一遍全文，给出一句话总结、核心观点和每一章的结论。少数值得细读的章会标 ★，并说明理由。
- 可以写上你关心什么，例如「故障恢复」，导读会按它判断轻重，并列出最相关的原文。不填就是通用导读。
- 每条引文都会在原文里核对，点一下就跳过去；原文里找不到的会标为「未核实」。
- 导读存在笔记文件里，每个关注点一份，再次打开不会重新运行 agent。原文改了会提示你，由你决定是否重新生成。

## 归档

- 每份文档对应一个 `文件名.notes.md`，和原文放在一起；原文不会被修改。
- 可以手动编辑笔记，但请保留 `<!-- md-reader:… -->` 标记行。讨论和导读以外的文字会原样保留。
- 工作区根目录的 `.md-reader/` 存放发给 agent 的请求和回答的中转文件，正式内容在笔记里。超过 7 天的会自动清理，已忽略 Git。

## 自定义角色

在 `~/.ai-markdown-reader/roles/` 里新建 Markdown 文件，例如 `critic.md`：

```markdown
---
name: critic
label: 挑漏洞
agent: codex
---
找出这段话里最弱的一个假设，说明它在什么情况下不成立。
```

`label` 和 `agent` 可省略。与内置的 `ask`、`discuss` 同名时会替换内置角色。

## 权限与隐私

插件以你的账户权限运行自己的代码：在本机的 Orca 工作区里按内容查找当前打开的文件，启动 agent，并向 agent 终端输入一行指向请求文件的文字。它没有服务器，也不收集数据；你发送的内容会交给你选择的 agent。agent 写回答文件时，可能会先征求你的同意。

## 语言

界面跟随 Orca 的语言：中文界面显示中文，其他显示英文。AI 用你提问的语言回答。每份笔记的标签沿用创建时的语言。
文案都在 `src/strings.ts`。

## 开发

```bash
npm install && npx tsc --noEmit -p . && orca plugin test . && orca plugin check .
```

## 许可证

[MIT](LICENSE)。包含 [marked](https://github.com/markedjs/marked)（MIT）和 [LobeHub Icons](https://github.com/lobehub/lobe-icons) 的 agent 图标（MIT），图标商标归各自所有者。

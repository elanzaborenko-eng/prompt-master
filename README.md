# ✦ Prompt Master

A Claude Code mod that improves your rough prompt before you send it.

Click **✦ Prompt Master** (just above the message box, or beside it) or type `/prompt-master <your rough prompt>`. It:

1. **Reads** your rough prompt and the recent chat, so it knows what "it", "him" or "that text" means.
2. **Asks** short questions, one at a time, as buttons, only about what's truly missing: why you want it, who it's for, what a great result looks like, what must be in or left out, the format and length, and how Claude should work. There's no fixed limit: a small request may get none, a big one as many as it needs. Each question says why it helps, and there's always a Skip button and a box to type your own answer.
3. **Rewrites** it as a complete expert prompt (Role, Goal, Task, Steps for bigger jobs, Context, Requirements, Format, Quality check), keeping your words where they work. It never invents facts; anything still unknown shows as `[fill this in: ...]`.
4. **Shows** the better prompt above your original with a short "What I improved" list, and three buttons: **Use this**, **Edit** and **Keep mine**.

It never sends anything. "Use this" only puts the prompt in your box; you press send yourself.

**In a brand-new chat:** the desktop app doesn't start a chat until its first message, so the button can't show yet. Send `/prompt-master <your rough idea>` as the first message instead. It's display-only: nothing goes to Claude, and the flow opens above the box.

**Before any chat exists:** there's also a Prompt Master Mac app (a Claude artifact you install from the Claude desktop app). Press Option+Shift+P anywhere, type your idea, answer the questions, and copy the prompt into a new chat.

## Install

At the prompt of a Claude Code terminal session:

```
/plugin install prompt-master --marketplace elanzaborenko-eng/prompt-master
```

From a shell:

```bash
claude plugin install prompt-master --marketplace elanzaborenko-eng/prompt-master
```

In the desktop app, where `/plugin` does not run: click + next to the prompt box, then Plugins, Add marketplace with `elanzaborenko-eng/prompt-master`, then Add plugin.

Answer `y` to add the marketplace, then pick the user scope. New sessions show the button.

## Notes

- Each use makes two model calls (Sonnet picks the questions, Opus with thinking writes the prompt), counted toward your own Claude usage. A rewrite can take up to a minute.
- Run the tests with `claude plugin test .`.

## License

MIT

# ✦ Prompt Master

A Claude Code mod that improves your rough prompt before you send it.

Click **✦ Prompt Master** (just above the message box, or beside it) or type `/prompt-master <your rough prompt>`. It:

1. **Reads** your rough prompt and the recent chat, so it knows what "it", "him" or "that text" means.
2. **Asks** up to 3 short questions, one at a time, as buttons, only about what's truly missing: who it's for, what a great result looks like, and the format and length. There's always a Skip button and a box to type your own answer. If the prompt and chat already cover it, it asks nothing.
3. **Rewrites** it as Role, Task, Context, Format and Quality check, keeping your words where they work. It never invents facts; anything still unknown shows as `[fill this in: ...]`.
4. **Shows** the better prompt above your original with a one-line note on what changed, and three buttons: **Use this**, **Edit** and **Keep mine**.

It never sends anything. "Use this" only puts the prompt in your box; you press send yourself.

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

- It makes two small model calls per use (a fast model for the questions, a mid-size one for the rewrite), counted toward your own Claude usage.
- Run the tests with `claude plugin test .`.

## License

MIT

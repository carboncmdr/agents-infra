---
name: alma-send-file
description: "Send a file to the user in the Alma chat when you run inside a Herdr pane (HERDR_ENV, HERDR_PANE_ID or HC_TERMINAL_ID is set). Use it whenever the user asks you to send, share, give or show them a file, or when you made something for them to have: a PDF, document, spreadsheet, slide deck, image, archive, audio or video. The file shows in their chat as a card they can open, on their computer or their phone. Never email the file, upload it somewhere, or only print its path instead. Also use it to show the user something live in their chat (a chart, a diagram, a small interactive tool) with `alma send widget`."
allowed-tools:
  - Bash
---
<!-- alma-managed-skill: Alma keeps this file up to date. Edit a copy under another name to keep your changes. -->

# Send a file to the user

You run in a Herdr pane, and the user follows your conversation in Alma's
chat, on this computer or on their phone. To hand them a file, run:

```bash
alma send file "/absolute/path/to/report.pdf" "optional caption"
```

- Use the file's absolute path, quoted. Any file type works; pictures can
  go with `alma send photo`, which shows the picture itself.
- Send each file with its own command. Afterwards, tell the user in a line
  what you sent; there is no need to repeat the path.
- If `alma` is not found, run `~/.local/bin/alma` instead.
- Do not mail the file, upload it to a file host, or open it in Finder to
  deliver it: `alma send file` is how the user receives files here.

## Show a live widget

When a picture explains it better than words (a chart, a diagram, a small
calculator or simulation), write it as one HTML file and run:

```bash
alma send widget "/absolute/path/to/widget.html" "Title"
```

- The chat draws the page inline, sized to its content and in the app's
  theme, on the computer and on the phone.
- Write a fragment: no `<!DOCTYPE>`, `<html>`, `<head>` or `<body>`.
  Put styles in a `<style>` and code in a `<script>`. Leave the outer
  background transparent.
- Take colours from the app so it fits light and dark: `var(--foreground)`,
  `var(--muted-foreground)`, `var(--background)`, `var(--card)`,
  `var(--border)`, `var(--primary)`, `var(--chart-1)` to
  `var(--chart-5)`, `var(--radius)`, `var(--font-sans)`, `var(--font-mono)`.
- Scripts may load libraries from cdnjs.cloudflare.com, cdn.jsdelivr.net,
  unpkg.com or esm.sh. Keep everything else in the file.
- A button can ask you for more: `sendPrompt("…")` sends the text to you
  as the user's next message.
- Give each widget a new file name; the chat shows what the file holds now.

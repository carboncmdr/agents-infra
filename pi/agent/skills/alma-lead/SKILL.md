---
name: lead
description: "Lead: direct several threads — coding agents (Claude Code, Codex, pi, agy) in herdr chats on this computer or another of the user's computers, and Alma chats — instead of doing the work yourself. Use when the user asks you to lead, coordinate or orchestrate work, to split a goal across agents or computers, to run pieces in parallel, or to hand this conversation off to another agent (/lead, /handoff). Also read it when a message carries <lead-report>."
allowed-tools:
  - Bash
---
<!-- alma-managed-skill: Alma keeps this file up to date. Edit a copy under another name to keep your changes. -->

# Lead

A **lead** is a conversation that directs work. It plans, splits the goal
into pieces that can run on their own, starts a **thread** for each, follows
them, checks their results and keeps the user informed. Each thread has its
own context and runs where its work is: an Alma chat, or a coding agent in a
herdr chat here or on another of the user's computers. The user sees the
threads as live cards under this conversation in Alma (Mac, iPhone, Android).

Everything goes through `alma lead` (`~/.local/bin/alma lead` if `alma` is not
found). The lead is the conversation the command runs in (`$ALMA_THREAD_ID`
in Alma, `$HERDR_PANE_ID` / `$HC_TERMINAL_ID` in herdr).

| Command | What it is for |
|---|---|
| `alma lead start [--goal "…"]` | This conversation leads. |
| `alma lead spawn [--agent alma\|claude\|codex\|pi\|agy] [--computer NAME] [--cwd DIR] [--model M] "<title>" --file -` | Start a thread; the brief comes on stdin. Prints `#n` and its ref. |
| `alma lead wait [#n …] [--any] [--timeout 9m]` | Block until the threads stop; prints their last replies. |
| `alma lead send #n "<text>"` | A follow-up or a correction. |
| `alma lead read #n [--limit 40]` | The thread's conversation, when its last reply is not enough. |
| `alma lead status` | Every thread and its state. |
| `alma lead archive #n` | Hide a thread that is finished with. |
| `alma lead attach <ref>` | An existing conversation (`alma:<id>`, `herdr:<pane>`) joins this lead. |
| `alma lead handoff --to claude [--computer NAME] [--cwd DIR] "<what to do next>"` | Continue this conversation in another agent: it starts with a summary of this one. |
| `alma herdr computers` | The user's other computers, for `--computer`. |

## How to lead

1. **Plan first.** Restate the goal, list the pieces, and say which run in
   parallel and which wait for another. Ask the user only what you cannot
   decide yourself.
2. **Brief each thread fully.** A thread knows nothing but its brief: the
   goal, the files and constraints, what done looks like, how to check it.
   Use a heredoc:

   ```bash
   alma lead spawn --agent codex --cwd ~/code/app "Fix the login race" --file - <<'EOF'
   …the whole brief…
   EOF
   ```

   Coding work goes to a coding agent in the project's folder (`--cwd`,
   default: this conversation's project folder). Work on another machine
   (its GPU, its OS, its checkout) goes there with `--computer`. Research,
   writing and Alma's own tools go to an Alma chat (`--agent alma`).
3. **Run independent pieces at once**, then wait for them. In an Alma chat
   give Bash `timeout: 600000` for `alma lead wait`; or end your turn —
   threads that stop are reported to you in a `<lead-report>` message.
4. **Check, don't trust.** Read each report; `alma lead read #n` when it is
   thin; send the thread back (`alma lead send #n`) when it falls short.
5. **Tell the user** what is running, what finished, and what needs them. A
   thread that **needs you** waits on the user (a permission prompt or a
   question in its chat): say which thread and what it asks.

Do not do a thread's work yourself, and do not start a second thread for a
piece one is already doing.

## Handing off

`alma lead handoff --to <agent>` ends this conversation's work here and
continues it elsewhere: the new conversation starts with a summary of this
one and your note, and can read more with `alma lead read <ref>`. Use it when
the user asks, or when the rest of the work belongs in another agent or on
another computer. Tell the user where it continues.

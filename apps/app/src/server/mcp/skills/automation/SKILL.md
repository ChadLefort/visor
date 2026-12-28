---
name: automation
description: Start a chat in Visor, keep the user's crons and run their scripts with Visor's `hand_off`, `chat_answer`, `cron` and `run_script` tools. Use when the user wants an agent in Visor to take something on, wants work done later or on a schedule, or names one of their scripts.
---

# Have Visor do the work

## Pick the tool

- **Now, by another agent.** `hand_off` with the `chat` action. The rest of that tool's description is for Visor's own chats.
- **Later, or again and again.** `cron`.
- **A script the user already has.** `run_script`.

## Start a chat

1. Write `prompt` as a complete brief: what to do, where, and how to tell it is done. The chat sees nothing of your conversation.
2. Keep the key in the result, like `chat-…`. The chat works on its own, and the user can follow it in Visor under Chats.
3. When you need its answer, call `chat_answer` with that key. It waits for the chat to finish. If it says the chat is still working, call it again.
4. When the answer says the chat waits for the owner, tell the user what it asked. They answer it in Visor.

`chat_answer` can't read a chat you started on another of the user's machines with `instance`. Its answer goes to the user in Visor as a report, so point them there.

If nobody needs the answer now, say it has started and stop there. The key still works later, and `search_chats` finds one you lost.

## Keep a cron

1. `list` first, so you change the cron that is there instead of adding a second one.
2. `save` a new one with `name`, `prompt`, `schedule` and `timeZone`, or an existing one with its `id` and only the fields that change. Each run sees only the prompt, so make it a complete brief too.
3. Tell the user when it next runs, which the answer says.

To try one now, use `run`, then `chat_answer` with the chat it names to read what it said. To pause one, `save` it with `enabled` false. `delete` can't be undone.

## Run a script

Give `run_script` the file name. A name that isn't there is answered with the ones that are. A script can take minutes.

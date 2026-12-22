# Tool evals

Evals have real chats with a real model and check which tools it called, how it filled them in and what it answered. Run them after changing a tool's description, the system prompt or code mode. They live in [`apps/app/evals`](../../apps/app/evals).

Each chat costs money, so tests, checks and CI never run them. They only use the `claude` CLI and its login on this Mac.

## Run them

Some cases make a real worktree with this checkout's `visor`, so a run asks for `bun run cli:build` when it isn't built.

```sh
bun run evals --model claude-opus-5-6
bun run evals --only 'cron-*,todo-add' --reps 3
bun run evals --suite codemode --codemode both --reps 3
```

| Option       | Meaning                                                           | Default           |
| ------------ | ----------------------------------------------------------------- | ----------------- |
| `--model`    | The Claude model                                                  | `claude-opus-5-6` |
| `--suite`    | `tools` covers every tool, `codemode` covers when a script helps  | `tools`           |
| `--only`     | Case names, split by commas. A star at the end matches any ending | all               |
| `--reps`     | How often to run each case                                        | 1                 |
| `--at-once`  | Chats at the same time, up to 4                                   | 2                 |
| `--codemode` | `on`, `off`, or `both` to run each case both ways                 | `on`              |
| `--held-out` | Runs only the held-out cases                                      | off               |
| `--label`    | The run's name                                                    | time and model    |

A run stops when Claude reports a usage limit, and keeps what it has.

## Where a run happens

Every run goes through `sandbox-exec`, and refuses to start without it. Chats can't read or write the home folder outside their own folders, reach the installed Visor, or start commands like `gh` and `open`. The exception is what Claude Code needs to stay signed in, which is its own folders and `~/Library/Keychains`. Tools that reach other services, such as mail, Home Assistant, the browser and the web, answer from [`stand-ins`](../../apps/app/evals/stand-ins).

Results and transcripts stay in `~/.visor-eval/<label>`. Nothing goes in the repo. The projects chats work in are deleted when the run ends.

## Read the report

A run prints its report at the end. To see it again, or to compare two runs:

```sh
bun run evals:report <label>
bun run evals:report <before> <after>
```

- **Right** counts chats where every check passed. Each wrong chat is listed with its reason.
- **Round trips** are the model's replies. Each one reads the whole conversation again.
- **List price** is what the API charges for the tokens, whatever plan the login has. A run stops if the model has no price, because its costs would read as zero.
- A comparison shows the median of each side, with the range of the middle half of the chats. The change is of the average over the cases both sides have. The 95% range comes from drawing the cases again at random. When it includes zero the change is within noise.
- **Script use** counts chats that wrote a code mode script. Where a script is clearly better, the rest are misses. Where it is clearly worse, the count is overuse.

One run of a case says little, since a model answers differently each time. Use at least three reps before you believe a difference.

## Add a case

1. Pick the file for its area in [`tools`](../../apps/app/evals/tools) or [`codemode`](../../apps/app/evals/codemode). [`case.ts`](../../apps/app/evals/chats/case.ts) lists the fields.
2. Write the message as the owner would. Don't name the tool, and don't repeat words from its description.
3. Check what matters with [`checks.ts`](../../apps/app/evals/checks/checks.ts), and leave open how the model gets there. Check the answer too when there is one.
4. Run it three times with `--only`. Read the transcript of a wrong chat before you decide whether the case or the product is at fault.

| Field           | Meaning                                                                       |
| --------------- | ----------------------------------------------------------------------------- |
| `where`         | `general` is a chat without a project                                         |
| `turns`         | What the owner sends, one after the other. A ticket's own start comes first   |
| `checks`        | Each returns what is wrong, or nothing. All of them have to pass              |
| `files`         | The project's files, committed before the chat. A `.png` gets a real picture  |
| `profile`       | Files in the profile, like `memory/USER.md`                                   |
| `seed`          | Adds todos, crons or other chats first. Returns a todo to start the chat from |
| `web`, `search` | What each address answers, and what a web search finds                        |
| `site`, `home`  | The pages the browser shows, and the devices in the home                      |
| `linked`        | Links another Visor named cake that has the project                           |
| `real`          | Tools that really run although they have a stand-in                           |

For a code mode case, set `script` to `better`, `worse` or `either`. One bash command that does the whole job is as good as a script, so those cases are `either`. Mark about a third of them `heldOut`. Leave those alone while you change wording, and run them once at the end. That shows whether the change helps in general or only fits the cases you looked at.

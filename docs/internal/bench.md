# Performance bench

The bench measures a production build of this checkout on fixture workloads. Run it from the repo root with Bun. Proof rules and first-load budgets are in [testing](testing.md#performance).

- Builds go into ignored `apps/app/perf/build/` (never `dist/` or tracked paths), and results go to ignored `apps/app/perf/results/<sha>-<time>.json`.
- The demo runs on a free loopback port (never 3141 or 3142), uses no paid models or installed app, and stops all child processes and its private Chrome on exit.
- Browser groups require Chrome (`CHROME_BIN` on Linux).
- A full run takes about 3.5 minutes, plus about 2.5 minutes for `shift`. `lighthouse` takes about 8 minutes, so it's left out of full runs; see [Lighthouse](#lighthouse).

## Commands

| Command                                                        | Does                                                                                                                                  |
| -------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| `bun run bench`                                                | Full run, writes a result file                                                                                                        |
| `bun run bench --only <groups>`                                | Runs selected groups and writes a result file                                                                                         |
| `bun run bench --compare [<file-or-ref>]`                      | Compares against `apps/app/perf/baseline.json`, a file, or the newest result at a Git ref. Exits 1 on regressions, 2 on invalid input |
| `--baseline <file>`, `--no-fail`                               | Selects the baseline; reports regressions without failing                                                                             |
| `--record [--history <file>]`                                  | Records the run in SQLite (with comparison fields under `--compare`)                                                                  |
| `bun run bench:baseline [--runs N] [--baseline <file>]`        | Writes medians of the newest N full runs (default 3) for one commit and source fingerprint                                            |
| `bun run bench:micro`                                          | Prints tinybench's table without recording                                                                                            |
| `bun run bench:report [--last N] [--history <file>]`           | Prints trends for the last N recorded runs (default 10)                                                                               |
| `bun run bench:nightly [--baseline <file>] [--history <file>]` | Full compare and record with compact output for a Visor cron                                                                          |
| `bun run bench:shift`                                          | Layout shift pages with screenshots; see [Layout shift](#layout-shift)                                                                |
| `bun run bench --only lighthouse`                              | Lighthouse scores and metrics with HTML reports; see [Lighthouse](#lighthouse)                                                        |

Groups are `micro,endpoints,frame,bundle,visor,backend,server,loads,shift,stream,idle,interactions`. `server` also writes `render` metrics. The `ios` and `lighthouse` groups run only on their own; see [iPhone](#iphone) and [Lighthouse](#lighthouse). `bun run bench --only endpoints` skips the build and takes about 15 seconds.

## Gotchas

- `micro` runs first while the machine is quiet. `endpoints` hits the API handler directly on a fixture backend ([`endpoint-backend.ts`](../../apps/app/src/build/bench/endpoint-backend.ts)). `frame` runs `bun run --cwd apps/frame bench` with 6x CPU throttling to match the board.
- `backend` runs the daemon from source, not the app bundle, taking the fastest of 7 starts to avoid cold-file noise. The demo serves the production build with `--production`, through the desktop's listener, and runs with `--no-jira` to keep intake polls out of idle traffic.
- The demo and opened pages share a clock starting at [`demo-clock.ts`](../../packages/testing/src/demo/demo-clock.ts) (`--clock`), keeping due items, calendar, and Needs you timestamps deterministic.
- `shift`, `stream`, and `idle` wait for demo quiescence and fail after 180 s. Other timeouts are 90 s for stream quiet, 60 s for page load, and 30 s for DOM settling.
- Stream event counts and short-reply patches aren't tracked because the 150 ms stream tick shifts them 10 to 20%.
- V8 JIT code adds a few MB to the heap, so compare heap growth against the baseline rather than zero.
- The demo reports its own RSS after a full GC because macOS `ps` under-reports compressed pages.

## Metrics

Every metric is lower-is-better except Lighthouse scores. Pages are `/chat`, `/work/$key` (TEST-436), `/calendar`, `/settings`, and `/code`. Check load and environment warnings before blaming code for timing or heap spikes.

| Metric                                                                                                                                                                                                                                       | Measures, and what makes it worse                                                                                            |
| -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| `micro: <area>: <what>`                                                                                                                                                                                                                      | Lower round p50 of one function; extra scans, sorting, or copying                                                            |
| `endpoint: dashboard`, `dashboard after a change`, `dashboard full reread`                                                                                                                                                                   | Dashboard read on 300 chats (unchanged, after one rename, after reuse windows expire); rereading conversations               |
| `endpoint: archived page (50 rows)`, `todo list (300)`, `code folders`                                                                                                                                                                       | List reads; scanning every archived chat or full history                                                                     |
| `endpoint: code highlight (1,000 lines)`                                                                                                                                                                                                     | Server-side syntax highlighting of a 1,000-line file; slow grammars or repeated setup                                        |
| `endpoint: conversation open (300 turns)`, `conversation open after a commit (300 turns)`, `conversation settings (300 turns)`, `send message (300 turns)`                                                                                   | Work scaling with full transcript instead of latest page                                                                     |
| `endpoint: rename chat`, `pin`, `archive`, `snooze`, `todo check off`, `clear notice`, `model list`, `instances (one away)`, `settings` (each `endpoint: <name>`)                                                                            | Work beyond the single read or write and response, or blocking on an unreachable peer                                        |
| `frame: first idle paint`, `first photo`                                                                                                                                                                                                     | Morning reload until clock and photo paint; budget 2500 ms                                                                   |
| `frame: tap to click`, `tap to commit`, `tap to today`                                                                                                                                                                                       | Tap to Today's paint; `tap to today` budget 100 ms                                                                           |
| `frame: longest task on wake`, `switching tabs`, `on an update`                                                                                                                                                                              | Longest task (0 below 50 ms); budget 200 ms each                                                                             |
| `frame: idle today update`, `idle home update`, `idle minute tick`                                                                                                                                                                           | Idle main-thread time; rendering hidden views                                                                                |
| `bundle: <page> js`, `css`, `total js`, `total css`                                                                                                                                                                                          | Uncompressed bytes; new dependencies or eager imports                                                                        |
| `bundle: chunk <name>[ N]`                                                                                                                                                                                                                   | Ten largest chunks (optional; dropping out reports `gone`, not regression)                                                   |
| `visor: --version`, `managed services`                                                                                                                                                                                                       | CLI startup; eager imports                                                                                                   |
| `backend: first start`, `start`, `first page`                                                                                                                                                                                                | Process start to control socket response, then first page                                                                    |
| `server: demo rss after seeding`                                                                                                                                                                                                             | Demo RSS after full GC; caches and eager imports                                                                             |
| `server: /api/dashboard`, `/api/calendar/sources`, `conversation open` `p50`/`p90`                                                                                                                                                           | Pooled whole-response time; p90 catches recurring stalls                                                                     |
| `render: <page> first byte`, `html`                                                                                                                                                                                                          | SSR time to headers and full body                                                                                            |
| `load: <page> lcp`, `script`, `blocking time`, `dom nodes`, `js heap`                                                                                                                                                                        | Cold load; blocking time sums long tasks past 50 ms                                                                          |
| `load: js heap growth`, `resources growth`, `dom nodes growth`, `event listeners growth` (`over 10 rounds`), `secondary pages resources growth`, `secondary pages event listeners growth` (`over 4 rounds`), `open event stream connections` | Leaks from state, listeners, DOM nodes, or unread fetches outliving their page, plus open SSE connection count (`budget: 1`) |
| `shift: <page> <size> <visit> visit`, `parts moved`                                                                                                                                                                                          | See [Layout shift](#layout-shift)                                                                                            |
| `stream: dashboard size while replying`                                                                                                                                                                                                      | Dashboard event bytes during short follow-ups; extra or duplicated fields                                                    |
| `stream: long reply bytes`, `patches`, `react commits`, `commits/s`                                                                                                                                                                          | Six fixed 5 KB replies; oversized patches or lost batching                                                                   |
| `stream: demo rss after streaming`                                                                                                                                                                                                           | Retained stream buffers or per-conversation state                                                                            |
| `idle: dashboard bytes/min`, `conversation bytes/min`                                                                                                                                                                                        | 20 quiet seconds after first snapshot; extra heartbeats or refreshes                                                         |
| `interaction: <input>`, `<input> processing`                                                                                                                                                                                                 | 98th percentile of an input's interactions, to the next paint and in its handlers; see [Interactions](#interactions)         |
| `lighthouse: <page> <form factor> performance`, `accessibility`, `best practices`                                                                                                                                                            | Lighthouse category scores from 0 to 1, higher is better; a drop of more than 5 points regresses                             |
| `lighthouse: <page> <form factor> fcp`, `lcp`, `speed index`, `tti`, `tbt`, `cls`                                                                                                                                                            | Lighthouse's simulated load metrics; see [Lighthouse](#lighthouse)                                                           |

Tolerances live in `KINDS` in [`metrics.ts`](../../apps/app/src/build/bench/metrics.ts). A metric regresses past the larger of its relative allowance and absolute floor. That's 1 KB for bundles, 2.5% for DOM nodes, 10% for stream bytes, heap and RSS, 15% for commits and 20% for timings. Lighthouse blocking time gets 30% or 50 ms, and interactions 25% or 24 ms.

Endpoint and frame timings also fail against hard ceilings in `ENDPOINT_BUDGETS` ([`endpoints.ts`](../../apps/app/src/build/bench/endpoints.ts)) and [`frame.ts`](../../apps/app/src/build/bench/frame.ts), regardless of baseline. Raise a budget only for necessary work.

## Layout shift

The `shift` group loads each page in [`shift-pages.ts`](../../apps/app/src/build/bench/shift-pages.ts) at `wide` 2576x1408, `laptop` 1440x900, and `phone` 390x844, holding non-session/settings API reads until loading settles for 600 ms.

- **First visit** starts with empty storage; **return visit** pre-loads once so remembered skeletons paint.
- `shift: <page> <size> <visit> visit` checks Chrome CLS against per-page budgets in `shift-pages.ts`.
- `parts moved` counts named regions shifting or resizing >1 px or appearing late; any increase regresses, catching wrong-sized skeletons Chrome scores as 0.
- Return visits should move nothing. Lower a page's budget in the same commit that fixes its shift.
- `bun run bench:shift` writes screenshots, `shift.md`, and `shift.json` to ignored `apps/app/perf/shift/` (or `--out <dir>`, ~7 min total). Narrow with `--pages jira,github`, `--sizes phone`, `--visits return`, or `--origin <url>`.

## Interactions

Lighthouse and `load` measure only first loads. The `interactions` group ([`interactions.ts`](../../apps/app/src/build/bench/interactions.ts)) runs last in a full run, after `idle`, since it sends messages and checks off todos in the demo. It takes about 30 seconds.

- It sends real input in the bench's private Chrome at 1440x900 and reads Chrome's Event Timing entries (`durationThreshold` 16, grouped by `interactionId`), as Interaction to Next Paint does. An input Chrome counted without an entry was under 16 ms and counts as 16. One Chrome didn't count fails the run.
- `interaction: <input>` is the 98th percentile of each input's interactions over five rounds, from the input to the next paint. `<input> processing` is the same for the time its event handlers ran.
- Each typed character is an interaction of its own. The inputs are:
  - Opening the command palette on TEST-436.
  - Clicking between two Settings sections.
  - Opening a conversation from the `/chat` list.
  - Checking off a todo.
  - Typing a 33-character line in a new chat, and sending a message there.
- Chrome rounds durations to 8 ms and a headless frame is about 16 ms, so a rise of a frame or two is noise.

## Lighthouse

`bun run bench --only lighthouse` runs [Lighthouse](https://github.com/GoogleChrome/lighthouse)'s Node API on the production demo, in a private headless Chrome on the demo's clock ([`lighthouse.ts`](../../apps/app/src/build/bench/lighthouse.ts)). It audits `/chat`, `/work/$key` (TEST-436), `/todos` and `/settings` at Lighthouse's `desktop` settings and a `phone` run, with the performance, accessibility and best-practices categories. A run takes about 8 minutes, so it runs only on its own.

- Each value is the median of 3 Lighthouse runs. Timings use Lighthouse's simulated throttling. The phone run keeps Lighthouse's phone screen but swaps its slow 4G and 4x CPU slowdown for Wi-Fi round trips (5 ms, 100 Mbps) and a 2x slowdown. Phones reach Visor over home Wi-Fi. Its numbers don't compare with public mobile scores. `tti` is Lighthouse's Time to Interactive, `tbt` its Total Blocking Time and `cls` its Cumulative Layout Shift.
- The demo trusts loopback requests, so Lighthouse audits the signed-in app. A run fails when Lighthouse lands outside the page it opened, reports a runtime error, or gives no score.
- Each page's last HTML report goes to ignored `apps/app/perf/results/lighthouse/<sha>-<time>/`, and the bench prints its path along with the scored accessibility and best-practices audits it fails.
- Its baseline is `apps/app/perf/baseline-lighthouse.json` (`bun run bench:baseline --only lighthouse`), which `bun run bench --only lighthouse --compare` uses by default. `--compare <ref>` takes the newest Lighthouse run at that ref.

## iPhone

`bun run bench --only ios` measures the iPhone app with XCTest's performance metrics in `PerformanceTests` (`apps/ios/VisorUITests`), against a demo started with these chats:

- `--long-chat` has 300 turns, each with tool calls and a markdown reply, an edit every fifth and a screenshot every 25th.
- `--heavy-chat` has 60 rounds and 970 entries, shaped like the owner's real laggy chats. It has about 105 pictures of some 220 KB each, most of them in tool results, so the 200-entry page the phone gets is about 5 MB. Each round has a batch of reads and a search, a file write or an edit with its diff, two commands with long output, and a screenshot. Its reply has lists and a code block, sometimes a script, a table or a picture.
- `--shaped-chats` adds the two in [Shaped chats](#shaped-chats).

[`tooling/ios/ios-bench.ts`](../../tooling/ios/ios-bench.ts) builds the UI tests and an unsigned Release app, makes its own iPhone 17 simulator on iOS 27.2 (`24B8117`), runs the tests, reads the result bundle with `xcrun xcresulttool`, and deletes the simulator. A run takes about 20 minutes, less once its builds in `$TMPDIR/visor-ios-bench` are warm.

- The tests drive the demo through Debug-only launch arguments, so they build Debug with `-O`. Timings come from the simulator on this Mac, so compare them only with other runs here.
- Each value is the median of 5 iterations. `ios: cold launch` uses `XCTApplicationLaunchMetric` to the first responsive frame. `launch to content` is the clock time from a fresh launch until Home shows a demo row. `open long chat` is the clock time from tapping the chat in the list until its latest turn shows, reopening it in the same process each time. Those two include XCUITest finding what they wait for.
- The other tests launch once and repeat their window in that process. XCTest's CPU and memory metrics count only the window when they're made after the app is running; made before a launch, or kept across a relaunch, they report the process's totals since it launched. The hitch metrics are made the same way, but only a phone reports them, so how they count is unchecked.
- `scroll cpu` and `scroll instructions` are the app's CPU for six flicks back from the long chat's latest turn. `scroll while replying cpu` and `scroll while replying instructions` run from the start of the scripted 20 KB reply to "explain every chamber" until it finishes, with two flicks back on the way. `streaming cpu` and `streaming instructions` run from Send until the scripted 5 KB reply finishes. Instructions move least between runs.
- `open heavy chat`, `scroll heavy chat cpu` and `scroll heavy chat instructions` are the same windows on the heavy chat. `heavy chat live pass cpu` and `heavy chat live pass instructions` run from Send until the scripted reply to "run the next pass on the chamber board" finishes. That turn adds about 27 entries one by one (checklists, reads, two commands, two file writes, two edits, three pictures), and each one moves the 200-entry page the server sends. `memory after a heavy chat live pass` is what the app holds when a pass ends and `peak memory in a heavy chat live pass` its peak during one. Each pass adds to the chat, so later iterations stream into a slightly longer one.
- `bun run dev:demo --heavy-chat` adds the heavy chat, "Rebuild the chamber board with me", to a demo opened by hand, on the web or a phone. Send it "Run the next pass on the chamber board." for a live pass.
- `memory after browsing` is what the app holds after a walk through Home, the chat list and the long chat, and `peak memory while browsing` its peak during the walk. `app size` is the Release `Visor.app` with its extensions, before App Store thinning.
- `ios: scroll hitch ratio`, `scroll while replying hitch ratio`, `open long chat hitch ratio`, `streaming hitch ratio`, `open heavy chat hitch ratio`, `scroll heavy chat hitch ratio` and `heavy chat live pass hitch ratio` (ms of hitches per second) are optional: the simulator reports no hitches, so only a phone records them.
- Not measured yet: the terminal chat's earlier pages and subagent switching, which need a Rex workspace the demo doesn't have, and widget or Live Activity memory, whose extensions the tests don't launch.

### Shaped chats

`--shaped-chats` adds two made-up chats told in the shape of two long real ones: "Plan the Linden Street community garden with me" (301 entries) and "Build the Clover Hill hive log app" (1,143 entries, about 100 pictures). [`shaped-chat`](../../apps/app/src/demo/shaped-chat/) keeps each shape as numbers and kind names only. It has each entry's kind, the markdown blocks of its text with their lengths, and tool calls by catalog name (`other` for the rest) with their arguments' length. It also has tool output lines and length, edit patches, and each picture's width, height and bytes. The generator tells a shape in its scenario's invented story, the same way every time, with PNGs at the recorded sizes padded to the recorded bytes. `shaped-chat.test.ts` checks that measuring a generated chat gives its shape back. `PerformanceTests` opens, scrolls and streams into both (`ios: open study chat`, `ticket chat live pass cpu` and the rest of the heavy chat's readings), and `TranscriptLayoutTests` scrolls the ticket chat unless `VISOR_LAYOUT_CHAT` and `VISOR_LAYOUT_END` name another.

`bun run bench:chat-shape <name or directory> --out <file>` ([`extract.ts`](../../apps/app/src/demo/shaped-chat/extract.ts)) measures a chat `bench:export-chat` wrote. Check a new shape by eye before committing it: it must hold nothing but numbers and the kind names its schema allows.

### Real chats

`bun run bench:export-chat <conversation id> --db <copy> [--name name]` ([`export.ts`](../../apps/app/src/demo/real-chat/export.ts)) writes one conversation's entries from a copy of a Visor store to `~/.cache/visor-bench/<name>/chat.json`, readable by its owner alone and never inside the checkout. Make the copy with `sqlite3 ~/.config/visor/state.sqlite ".backup /path/to/copy.sqlite"`: the tool reads the copy into memory, starts nothing from it, and prints the size of the first page the phone gets. An export holds the chat's words and pictures, so it is never committed.

`VISOR_BENCH_REAL=<name or directory> bun run bench --only ios` (with `--device <udid>` for a phone) then starts the demo with `--real-chat`. That stores those entries as a chat named `Real chat: <name>` with one reply after them that says where it ends. The bench then runs `testOpenRealChat`, `testScrollRealChat` and `testStreamIntoRealChat` beside the others. Without it those three tests skip. Their metrics are the heavy chat's with the chat's name, such as `ios: open real chat ticket` and `real chat ticket live pass cpu`, all optional, since other runs lack them. `bun run dev:demo --real-chat <directory>` opens the same chat by hand. The demo's scripted model answers there, so nothing reaches a paid model, Jira or GitHub. A subagent's own conversation, artifacts and a ticket's stage don't come along, and a picture the chat links on the web loads from the web.

iPhone runs record `platform` as `iphonesimulator` or `iphoneos`, so Grafana can tell them apart, and compare and trend only with each other (`bun run bench:report --only ios`). Their baselines are `apps/app/perf/baseline-ios.json` (`bun run bench:baseline --only ios`) and `baseline-ios-device.json` with `--device`.

`--device <udid>` builds signed for that phone and runs there instead, never by default. Every run, the simulator's too, builds Visor Bench ([`Bench.xcconfig`](../../apps/ios/Bench.xcconfig)). Its id is `VISOR_BUNDLE_ID` plus `.bench`, with its extensions, app group and Keychain under that id and the `visor-bench` URL scheme. It installs beside Visor and never reads or replaces its sign-in. It gets no push or saved passwords, since the relay and `webcredentials` name only `com.visor.ios`.

The phone can't reach the demo on the Mac's loopback, so for the run the bench also serves it on the Mac's LAN address ([`lan-forward.ts`](../../apps/app/src/build/bench/lan-forward.ts)). The Debug app signs in there over `http://` in demo mode ([iOS app](ios-app.md)). That demo starts with `--sealed` ([`sealed.ts`](../../apps/app/src/demo/sealed.ts)):

- Its terminals show one line and run nothing, and a chat's commands say they didn't run.
- The editor runs no linter, formatter or language server, and a council installs no dependencies.
- Chats, projects and pictures stay inside its fixture home, and Settings keeps its directories and instances as they are.
- It starts no Chrome and reaches no keychain, Bitwarden or Discord.
- Its fetch, WebSockets and sockets reach only its own fixture servers on `127.0.0.1` (`sealConnections` in [`isolation.ts`](../../packages/testing/src/isolation/isolation.ts)), so no link, instance check or connector address sends it to another host or another port on this Mac.

It still takes every request as its owner's, so the gate answers only requests carrying a secret made for that run, which the tests pass to the app as `-VisorHeader`. The secret crosses the LAN in the clear, so anyone who sees it can read and change the demo's fixture data until the run ends. They can also have the sealed demo run git in its fixture repositories. Run it on a network you trust. The demo itself stays on loopback.

The first run registers Visor Bench's App IDs and app group with the team in `Local.xcconfig` (`-allowProvisioningUpdates`) and adds a Visor Bench icon and a `VisorUITests-Runner` app to the phone. Visor Bench asks for Local Network access, and macOS may ask to let Bun accept incoming connections.

### Another Mac

`bun run bench --only ios --host <ssh-host> [--device <udid>]` runs the iPhone bench on another Mac, so a quiet machine measures while this one keeps working. The host runs the same `bun run bench --only ios`, demo included. Its result file lands in `apps/app/perf/results/` here with `machine.host` set to the host name, and `--compare`, `--record` and the printed table work as they do for a local run. [`remote.ts`](../../apps/app/src/build/bench/remote.ts) runs these steps:

1. Over ssh with `BatchMode=yes`, so a key must already work, it checks that the host answers, has a checkout at `~/development/visor.ci`, has someone logged in at its screen and isn't running a bench already. With `--device` it also checks that `xcrun devicectl list devices` shows the phone on a cable.
2. It pushes HEAD to `refs/ci/run` in the host's `~/development/visor`. Uncommitted changes stay here, and the run warns that it didn't measure them.
3. It starts a LaunchAgent in the host's GUI session with `launchctl bootstrap gui/<uid>`. The agent checks out the commit with `git checkout --force --detach`, runs `bun install --frozen-lockfile`, then runs the bench with `~/.bun/bin` on PATH, Homebrew's environment for Zig, and `DEVELOPER_DIR` set.
4. Every 10 seconds it reads the job's state and new log lines, and prints the bench's progress lines here. When the job ends it copies the result back, unloads the job and deletes its plist. Ctrl-C here does the same from the moment it starts the job, which stops the bench on the host.

Make the checkout once on the host with `git -C ~/development/visor worktree add --detach ~/development/visor.ci`. A worktree sees the pushed ref directly. A clone works too, since the run fetches the ref from `~/development/visor`. The busy check only knows about runs this command started, so don't start one by hand in that checkout while a remote run is going.

The LaunchAgent exists because of the keychain. Over plain ssh the login keychain stays locked, and signing for a phone fails with `errSecInternalComponent`. `launchctl asuser` needs root. A job in the `gui/<uid>` domain runs in the logged-in session, where signing works. Simulator runs use the same path, which keeps one way of running. The host keeps the run script and log in `~/Library/Caches/visor-bench-remote/`, and the LaunchAgent's plist there only while the job runs. Read the log there when a run fails before any progress shows here.

If `VISOR_BENCH_REAL` is set here, the run passes its value through, and it names a chat exported on the host under its `~/.cache/visor-bench/`. The run never copies an export from this Mac. Without it the run uses the fixture chats, like a local run.

## Baselines and comparisons

- Comparisons warn on platform, CPU, core count, Bun version, or contract mismatches and mark changed kinds/units incomparable. Baseline aggregation requires exact matches (the committed Mac baseline in `apps/app/perf/baseline.json` is contract v2).
- Missing required metrics regress even under `--only`. Duplicate names, empty runs, and bad input exit 2.
- Dirty trees, host load, and source changes are annotations; the source fingerprint hashes tracked paths and contents only.
- `bench:baseline` flags `tight` or `NOISY` when spread consumes >=50% of tolerance. Quiet the machine first; the bench also warns when load exceeds core count.

## Nightly

Build a baseline from three quiet runs on the nightly host, then schedule `bun run --silent bench:nightly --baseline <file>` in a Visor cron (`--silent` hides Bun's command echo).

- Clean `ok` runs with no warnings print nothing, so no chat starts.
- Regressions or failures exit 0 and print regressed metrics, their last 7 runs, commits since the last `ok` run, a reproduce command, and this doc's path (<6,000 chars). Full reports and demo logs sit beside the history DB.
- Busy hosts warn without hiding regressions; signals keep normal exit codes.

## SQLite history and Grafana

History defaults to `~/.local/share/pi-bench/history.sqlite`. Each run commits atomically so completed groups survive later failures. Status priority is `failed`, `refused`, `regressed`, `ok` (older DBs may have `busy` and empty `edition`).

[`history.ts`](../../apps/app/src/build/bench/history.ts) is the Grafana schema contract; update both together. `grp` uses the metric prefix (with `render` separate). Grafana converts idle bytes to binary `KB/min` and heap/RSS to binary `MB`. Open read-only with WAL access (never Visor's app DB) and map units from `metrics.unit`.

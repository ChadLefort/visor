# Performance bench

The bench measures a production build of this checkout on fixture workloads. Run it from the repository root with Bun. The rules for proving a change and the first-load budgets are in [testing](testing.md#performance).

- It builds into ignored `apps/app/perf/build/`, never `dist/` or a tracked path, and writes results to ignored `apps/app/perf/results/<sha>-<time>.json`.
- It runs the demo on a free loopback port, never 3141 or 3142, and never uses paid models or the installed app. It stops every child and its private Chrome when it ends.
- Browser groups need Chrome (`CHROME_BIN` on Linux).
- A full run takes about three minutes, plus about two and a half for `shift`.

## Commands

| Command                                                        | Does                                                                                                                                 |
| -------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| `bun run bench`                                                | Full run, writes a result file                                                                                                       |
| `bun run bench --only <groups>`                                | Measures some groups and writes a result file                                                                                        |
| `bun run bench --compare [<file-or-ref>]`                      | Compares with `apps/app/perf/baseline.json`, a file, or the newest result at a Git ref. Exits 1 for regressions, 2 for invalid input |
| `--baseline <file>`, `--no-fail`                               | Picks the baseline; reports regressions without failing                                                                              |
| `--record [--history <file>]`                                  | Records the run in SQLite, with comparison fields under `--compare`                                                                  |
| `bun run bench:baseline [--runs N] [--baseline <file>]`        | Writes medians of the newest N full runs (3 by default) of one commit and source fingerprint                                         |
| `bun run bench:micro`                                          | Prints tinybench's table, records nothing                                                                                            |
| `bun run bench:report [--last N] [--history <file>]`           | Prints trends for the last N recorded runs (10 by default)                                                                           |
| `bun run bench:nightly [--baseline <file>] [--history <file>]` | Full compare and record with compact output, for a Visor cron                                                                        |
| `bun run bench:shift`                                          | Layout shift pages only, with screenshots; see [Layout shift](#layout-shift)                                                         |

Groups are `micro,endpoints,frame,bundle,visor,backend,server,loads,shift,stream,idle`. `server` also writes `render` metrics. `bun run bench --only endpoints` needs no build and takes about fifteen seconds.

## Gotchas

- Micro runs first, while the machine is quiet. Endpoints run against a fixture backend of the bench's own ([`endpoint-backend.ts`](../../apps/app/src/build/bench/endpoint-backend.ts)), straight to the API handler. Frame runs `bun run --cwd apps/frame bench` on a CPU slowed six times, as on its board.
- `backend` runs the daemon's source, not the app's bundle. Each of its metrics is the fastest of seven starts, because the first start after a build reads cold files. The demo serves the production build through `production-preload.ts`, with `--no-jira` so intake polls stay out of idle traffic.
- The demo and every page the bench opens run on one clock. It starts at [`clock.ts`](../../apps/app/e2e/clock.ts)'s instant when the demo starts (`--clock`) and ticks from there, so what's due, the calendar and the times in Needs you read the same whenever the bench runs.
- `shift`, `stream` and `idle` wait until nothing in the demo runs, and fail if work is still running after 180 seconds. Other deadlines: 90 seconds for stream quiet, 60 for page load, 30 for DOM settling.
- Stream event counts and short-reply patches aren't metrics, because the 150 ms stream tick moves them 10 to 20%.
- V8's optimized code grows the heap a few MB, so compare heap growth with the baseline, not zero.
- The demo reports its own RSS after a full collection, because `ps` on macOS reads low when pages are compressed.

## Metrics

Every metric is lower-is-better. Pages are `/chat`, `/development/$key` (TEST-436), `/calendar`, `/settings` and `/code`. Timing and heap rises can come from a busy host, so check load and environment warnings first.

| Metric                                                                                                                                                     | Measures, and what makes it worse                                                                           |
| ---------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| `micro: <area>: <what>`                                                                                                                                    | Lower round p50 of one function; more scans, sorting or copying                                             |
| `endpoint: dashboard`, `dashboard after a change`, `dashboard full reread`                                                                                 | Dashboard read on 300 chats: unchanged, after one rename, after reuse windows pass; rereading conversations |
| `endpoint: archived page (50 rows)`, `todo list (300)`, `code folders`                                                                                     | List reads; reading every archived chat or conversation history                                             |
| `endpoint: conversation open (300 turns)`, `conversation open after a commit (300 turns)`, `conversation settings (300 turns)`, `send message (300 turns)` | Work that grows with the transcript instead of its latest page                                              |
| `endpoint: rename chat`, `pin`, `archive`, `snooze`, `todo check off`, `clear notice`, `model list`, `settings` (each `endpoint: <name>`)                  | Work beyond the one write or read and its answer                                                            |
| `frame: first idle paint`, `first photo`                                                                                                                   | Morning reload until clock and photo show; budget 2500 ms                                                   |
| `frame: tap to click`, `tap to commit`, `tap to today`                                                                                                     | Tap to Today's paint; `tap to today` budget 100 ms                                                          |
| `frame: longest task on wake`, `switching tabs`, `on an update`                                                                                            | Longest task (0 below 50 ms); budget 200 ms each                                                            |
| `frame: idle today update`, `idle home update`, `idle minute tick`                                                                                         | Main-thread time when idle; rendering what isn't shown                                                      |
| `bundle: <page> js`, `css`, `total js`, `total css`                                                                                                        | Uncompressed bytes; new dependencies or eager imports                                                       |
| `bundle: chunk <name>[ N]`                                                                                                                                 | The ten largest chunks, optional, so one leaving the ranking is `gone`, not a regression                    |
| `visor: --version`, `managed services`                                                                                                                     | CLI start; eager imports                                                                                    |
| `backend: first start`, `start`, `first page`                                                                                                              | Process to control socket answering (when the app opens its window), then the first page                    |
| `server: demo rss after seeding`                                                                                                                           | Demo RSS after a full collection; caches and eager imports                                                  |
| `server: /api/dashboard`, `/api/calendar/sources`, `conversation open` `p50`/`p90`                                                                         | Pooled whole-response time; p90 catches recurring stalls                                                    |
| `render: <page> first byte`, `html`                                                                                                                        | Server render to headers and to the full body                                                               |
| `load: <page> lcp`, `script`, `blocking time`, `dom nodes`, `js heap`                                                                                      | Cold load; blocking time sums each long task past 50 ms                                                     |
| `load: js heap growth`, `resources growth over 10 rounds`                                                                                                  | Leaks: state, listeners or unread fetches outliving their page                                              |
| `shift: <page> <size> <visit> visit`, `parts moved`                                                                                                        | See [Layout shift](#layout-shift)                                                                           |
| `stream: dashboard size while replying`                                                                                                                    | Whole-dashboard event bytes during short follow-ups; extra or duplicated snapshot fields                    |
| `stream: long reply bytes`, `patches`, `react commits`, `commits/s`                                                                                        | Six fixed 5 KB replies; oversized patches or lost batching                                                  |
| `stream: demo rss after streaming`                                                                                                                         | Retained stream buffers or per-conversation state                                                           |
| `idle: dashboard bytes/min`, `conversation bytes/min`                                                                                                      | 20 quiet seconds after the first snapshot; extra heartbeats or refreshes                                    |

Tolerances live only in `KINDS` in [`metrics.ts`](../../apps/app/src/build/bench/metrics.ts), so a baseline holds only measurements. A metric regresses past the larger of its kind's relative allowance and absolute floor: bundles exact with 1 KB spare, DOM nodes 2.5%, stream bytes 10%, commits 15%, heap and RSS 10%, timings 20%.

Endpoint timings also fail past `ENDPOINT_BUDGETS` in [`endpoints.ts`](../../apps/app/src/build/bench/endpoints.ts), and the frame's past its budgets in [`frame.ts`](../../apps/app/src/build/bench/frame.ts), whatever the baseline holds, and even when the baseline lacks the metric. Raise a budget only for work the answer needs.

## Layout shift

The `shift` group opens each page in [`shift-pages.ts`](../../apps/app/src/build/bench/shift-pages.ts) at `wide` 2576×1408, `laptop` 1440×900 and `phone` 390×844. It holds every API read but session and settings until the loading state is still for 600 ms, then lets them through.

- A **first visit** starts with empty storage. A **return visit** loads the page once first, so skeletons that remember their shape draw it. That's what the owner sees every day.
- `shift: <page> <size> <visit> visit` is Chrome's layout shift score, with a budget per page in `shift-pages.ts`.
- `parts moved` counts named parts that moved or resized by more than a pixel, or appeared late. Any increase regresses. Chrome scores content replacing a skeleton as new, so a wrong-sized skeleton often scores 0; the parts catch it.
- A return visit should move nothing. When you fix a page's shift, lower its budget in the same change.
- `bun run bench:shift` writes loading and loaded screenshots, `shift.md` and `shift.json` to ignored `apps/app/perf/shift/` or `--out <dir>`. Narrow it with `--pages jira,github`, `--sizes phone` and `--visits return`, or measure a running production demo with `--origin <url>`. All pages take about seven minutes.

## Baselines and comparisons

- Comparisons warn about platform, CPU, core count, Bun version and contract differences, and list changed kinds or units as not comparable. Baseline aggregation requires them to match. The committed Mac baseline is contract version 1 and the bench is version 2.
- Missing required metrics regress, including in groups `--only` selected. Duplicate names, empty measurements and bad input exit 2.
- Dirty trees, load and source changes are annotations. The source fingerprint hashes tracked file names and contents, so staging and untracked files don't change it.
- `bench:baseline` prints each metric's spread. `tight` or `NOISY` means noise uses half its tolerance or more; quiet the measurement first.
- The bench samples load average and warns past the core count. Other work on the machine, like another checkout's tests, makes every timing noisy.

## Nightly

Measure a baseline from three quiet full runs on the nightly machine, then use `bun run --silent bench:nightly --baseline <file>` as the Visor cron's command. `--silent` stops Bun echoing the script.

- An `ok` run with no warnings prints nothing, so the cron starts no chat.
- A regression or failure exits 0 and prints the regressed metrics, their last seven recorded runs, commits since the last `ok` run, a reproduce command and this page's path, under 6,000 characters. The full report, with the demo's startup log, goes beside the history database.
- A busy machine adds a warning and never hides a regression. Signals keep normal exit codes.

## SQLite history and Grafana

History defaults to `~/.local/share/pi-bench/history.sqlite`. Each run and its metrics go in one transaction; completed groups survive a later failure. Status is `failed`, `refused`, `regressed` or `ok`, in that priority, and load never overrides it. Old databases may hold `busy` statuses and an empty `edition` column.

The schema in [`history.ts`](../../apps/app/src/build/bench/history.ts) is a contract with the Grafana dashboard, so change both together. `grp` comes from the metric name prefix, and `render` is its own group. Units convert for Grafana: idle bytes become `KB/min` and heap and RSS `MB`, both binary, and the rest keep their unit. Open this database read-only in Grafana with access to its WAL files, never Visor's app database, and set each field's unit from `metrics.unit`.

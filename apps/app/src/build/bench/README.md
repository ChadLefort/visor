# Performance bench

Measures Visor's bundle size, server, page loads, streaming, idle cost and input responsiveness against fixture workloads, and compares runs.

## Run

From the repository root:

```sh
bun run bench                     # a full run, saved under apps/app/perf/results/
bun run bench --only bundle       # selected groups
bun run bench --compare           # against apps/app/perf/baseline.json
bun run bench:report              # trends from the recorded history
bun run bench:shift               # each page's loading and loaded screenshots and layout shift
bun run bench --only lighthouse   # Lighthouse scores and HTML reports for the main pages
bun run bench:git <empty directory>  # builds a 100,000-commit repository and times the Git panel on it
```

## Where it fits

This is app build tooling in `apps/app/src/build/bench`. It builds this checkout into ignored `apps/app/perf/build/` and never touches ports 3141 or 3142, paid models, or the installed app.

## Docs

See [performance bench](../../../../../docs/internal/bench.md) for commands, nightly runs, history, and metrics, and [testing](../../../../../docs/internal/testing.md#performance) for when to run it.

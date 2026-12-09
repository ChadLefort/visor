import { ROOT } from '../repo';
import { readable } from './check-output';
import { report, STAGES, summary } from './check-stages';
import type { Result, Stage } from './check-stages';

// Stdout and stderr share one pipe so their lines keep the order the stage wrote them in.
const run = async (stage: Stage): Promise<Result> => {
  const started = performance.now();

  const child = Bun.spawn(['sh', '-c', 'exec "$0" run "$1" 2>&1', process.execPath, stage.script], {
    cwd: ROOT,
    env: process.env,
    stdout: 'pipe',
    stderr: 'inherit',
  });

  const [output, exitCode] = await Promise.all([new Response(child.stdout).text(), child.exited]);

  return {
    stage,
    passed: exitCode === 0,
    output: readable(output),
    seconds: (performance.now() - started) / 1000,
  };
};

const main = async () => {
  if (process.argv.length > 2) {
    console.error('Usage: bun run check');
    process.exit(2);
  }

  const live = Boolean(process.stdout.isTTY) && !process.env.NO_COLOR;
  const started = performance.now();
  const results: Result[] = [];

  for (const stage of STAGES) {
    if (live) process.stdout.write(`\u001B[2m… ${stage.name}\u001B[0m`);

    const result = await run(stage);

    if (live) process.stdout.write('\r\u001B[2K');

    console.log(report(result, live));
    results.push(result);
  }

  console.log(`\n${summary(results, (performance.now() - started) / 1000)}`);
  process.exit(results.every(({ passed }) => passed) ? 0 : 1);
};

if (import.meta.main) await main();

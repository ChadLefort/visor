import { formatWarning } from './nightly-report';
import { runNightly } from './nightly-run';
import { withSignalCleanup } from './process';

await withSignalCleanup(async () => {
  try {
    const report = await runNightly(process.argv.slice(2));

    if (report) console.log(report);
  } catch (error) {
    console.log(formatWarning('failed', error instanceof Error ? error.message : String(error)));
  }
});

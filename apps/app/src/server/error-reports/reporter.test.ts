import { expect, test } from 'bun:test';

import type * as ReporterModule from './reporter';

test('the daemon and the server bundle share one reporter, so the log sink reaches the one that runs', async () => {
  // Another query makes the module load again, as the daemon's and the bundle's copies are.
  const copy = (name: string): Promise<typeof ReporterModule> => import(`./reporter.ts?${name}`);

  const [daemon, bundle] = await Promise.all([copy('daemon'), copy('bundle')]);

  expect(daemon).not.toBe(bundle);
  expect(daemon.errorReporter).toBe(bundle.errorReporter);
});

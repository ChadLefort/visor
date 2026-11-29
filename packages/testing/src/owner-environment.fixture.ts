import { expect, test } from 'bun:test';
import { execFileSync } from 'node:child_process';

// Started by isolation.test.ts with a made-up owner's environment: what this test process and
// the children it starts each way see, for that test to look through.
test('reports the environment it and its children start with', async () => {
  const report = {
    process: Object.entries(process.env).map(([name, value]) => `${name}=${value}`),
    spawn: Bun.spawnSync(['/usr/bin/env']).stdout.toString().split('\n'),
    childProcess: execFileSync('/usr/bin/env').toString().split('\n'),
    shell: (await Bun.$`/usr/bin/env`.text()).split('\n'),
  };

  expect(report.process.length).toBeGreaterThan(0);
  console.log(`environment: ${JSON.stringify(report)}`);
});

import { afterEach, expect, test } from 'bun:test';

import { childHome, removeChildHomes, runBun } from '~/lib/processes/bun-child.fixture';

afterEach(removeChildHomes);

for (const phase of ['success', 'opener-failure', 'cleanup-failure']) {
  test(`private web startup ${phase} uses the owned runtime, real HTTP cookie and drained cleanup`, async () => {
    const home = await childHome('visor-web-launch-');

    const { status, stdout, output } = await runBun(
      [
        '--no-install',
        new URL('./runtime.web-launch.fixture.ts', import.meta.url).pathname,
        phase,
        home,
      ],
      { HOME: home, USERPROFILE: home, PATH: '/usr/bin:/bin:/usr/sbin:/sbin' },
    );

    expect(status, output).toBe(0);
    expect(stdout).toContain(`web-launch-${phase}-ok`);
  });
}

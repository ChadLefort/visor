import { afterEach, expect, it } from 'bun:test';

import { childHome, removeChildHomes, runBun } from '~/lib/processes/bun-child.fixture';

afterEach(removeChildHomes);

it.each(['close', 'private-stop', 'bind-failure', 'failed-drain', 'reuse', 'restart'])(
  'owns a fresh shared profile and preserves private control safety during %s',
  async (phase) => {
    const home = await childHome('visor-runtime-backend-');

    const { status, stdout, output } = await runBun(
      ['--no-install', new URL('./runtime.backend.fixture.ts', import.meta.url).pathname, phase],
      { PATH: '/usr/bin:/bin', HOME: home, USERPROFILE: home, TMPDIR: home },
    );

    expect(status, output).toBe(0);
    expect(stdout).toContain(`runtime-backend-${phase}-ok`);
  },
);

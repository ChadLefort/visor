import { expect, it } from 'bun:test';
import { mkdtempDisposable } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { DEFAULT_APPEARANCE } from '@visor/shared/appearance/themes';
import { eventually } from '@visor/testing/eventually.fixture';

import { createRexBridge } from '~/server/rex/bridge';

import { startDemoDevServers } from './dev-servers';

it('shows a stuck oven and what misses its cake until the shell restarts it', async () => {
  await using temporary = await mkdtempDisposable(join(tmpdir(), 'demo-'));
  let delivered = 0;

  await using rex = await startDemoDevServers(
    temporary.path,
    { read: async () => DEFAULT_APPEARANCE, watch: () => () => {} },
    () => {
      delivered += 1;
    },
  );

  expect(rex.socket).toStartWith(temporary.path);

  const bridge = createRexBridge(rex.socket);
  const { sessions } = await bridge.sessions();
  const [session] = sessions;
  const panes = session?.windows[0]?.panes ?? [];

  expect(sessions.map(({ windows }) => windows.length)).toEqual([1]);
  expect(panes.map(({ chatHarness }) => chatHarness)).toEqual([null, null, null]);

  const printed = panes.map(() => '');

  const stops = panes.map(({ id }, index) =>
    bridge.follow(session?.id ?? '', id, {
      part: (part) => {
        if (part.type === 'data') printed[index] += new TextDecoder().decode(part.bytes);
      },
      ended: () => {},
    }),
  );

  try {
    await eventually(() => printed[1]?.includes('/api/chambers'));

    const missing = () =>
      printed[1]?.split('ERROR chamber 09: oven timed out, no cake').length ?? 0;

    const before = missing();

    await eventually(() => missing() > before);

    await bridge.write(session?.id ?? '', panes[2]?.id ?? '', 'bun run oven:restart\r');
    await eventually(() => printed[2]?.includes('Cake delivered to chamber 09'));
    await eventually(() => printed[1]?.includes('/api/chambers/09/cake'));
    expect(delivered).toBe(1);

    const after = () => printed[1]?.split('/api/chambers/09/cake')[1] ?? '';

    await eventually(() => after().split('\n').length > 3);
    expect(after()).not.toContain('ERROR');
  } finally {
    for (const stop of stops) stop();
  }
});

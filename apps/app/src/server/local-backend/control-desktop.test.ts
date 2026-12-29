import { expect, it } from 'bun:test';

import type { LaunchTiming } from '../runtime/launch-timing';
import type { BackendClient } from './control';
import { startControlFixture } from './control.fixture';

it("hands the launcher's times to the backend, and only known steps and numbers", async () => {
  const received: LaunchTiming[] = [];
  const { client } = await startControlFixture({ launchTiming: (timing) => received.push(timing) });

  await client.reportLaunch({ steps: [['window', 240]], loginShell: 600 });
  expect(received).toEqual([{ steps: [['window', 240]], loginShell: 600 }]);

  const junk = { steps: [['/Users/owner/secret', 1]] } as unknown as LaunchTiming;

  await expect(client.reportLaunch(junk)).rejects.toThrow();
  expect(received).toHaveLength(1);
});

const cake = 'https://cake.example.com:3443';

const paneHost = async (address: string | undefined) => {
  const { client } = await startControlFixture({ paneHost: async () => address });

  return client.paneHost();
};

it("passes on this instance's pane address, and none when it has none", async () => {
  expect(await paneHost(cake)).toBe(cake);
  expect(await paneHost(undefined)).toBeUndefined();
});

it('hands a check the host saw to the backend, and refuses a malformed one', async () => {
  const received: unknown[] = [];
  const { client } = await startControlFixture({ paneSeen: (seen) => received.push(seen) });
  const seen = { nonce: 'a'.repeat(32), view: 4, partition: 'persist:visor-_general' };

  await client.paneSeen(seen);
  await client.paneSeen({ ...seen, partition: null });
  expect(received).toEqual([seen, { ...seen, partition: null }]);

  for (const junk of [
    { ...seen, nonce: 'A'.repeat(32) },
    { ...seen, nonce: 'a'.repeat(31) },
    { ...seen, view: -1 },
    { ...seen, partition: 'p'.repeat(201) },
    { nonce: seen.nonce, view: 4 },
  ]) {
    await expect(
      client.paneSeen(junk as Parameters<BackendClient['paneSeen']>[0]),
    ).rejects.toThrow();
  }

  expect(received).toHaveLength(2);
});

import { afterEach, expect, it } from 'bun:test';
import { mkdtemp, realpath, rm } from 'node:fs/promises';
import { join } from 'node:path';

import type { LaunchTiming } from '../runtime/launch-timing';
import { type BackendClient, connectBackend, startBackendControl } from './control';

const cleanup: (() => Promise<void>)[] = [];

afterEach(async () => {
  for (const close of cleanup.splice(0).reverse()) await close();
});

// What the desktop app asks of its backend over the control socket.
const fixture = async (desktop: Partial<Parameters<typeof startBackendControl>[0]>) => {
  const root = await realpath(await mkdtemp('/tmp/pbl-'));
  const database = join(root, 'state.sqlite');

  const control = await startBackendControl({
    root,
    database,
    origin: 'http://127.0.0.1:3141',
    assertOwner: async () => {},
    issueClaim: async () => ({ claim: 'fixture', expiresAt: Date.now() + 30_000 }),
    shutdown: async () => {},
    ...desktop,
  });

  cleanup.push(async () => {
    await control.close();
    await rm(root, { recursive: true, force: true });
  });

  const client = await connectBackend({ root, database });

  if (!client) throw new Error('The fixture backend is not answering.');

  return client;
};

// The launcher has no log of its own, so its times go to the backend's.
it("hands the launcher's times to the backend, and only known steps and numbers", async () => {
  const received: LaunchTiming[] = [];
  const client = await fixture({ launchTiming: (timing) => received.push(timing) });

  await client.reportLaunch({ steps: [['window', 240]], loginShell: 600 });
  expect(received).toEqual([{ steps: [['window', 240]], loginShell: 600 }]);

  const junk = { steps: [['/Users/owner/secret', 1]] } as unknown as LaunchTiming;

  await expect(client.reportLaunch(junk)).rejects.toThrow();
  expect(received).toHaveLength(1);
});

const cake = 'https://cake.example.com:3443';

const paneHost = (self: string | undefined, enabled: boolean) =>
  fixture({ paneHost: { self: () => self, enabled: async () => enabled } });

it("names this instance's link address only while it's linked and lends its pane", async () => {
  expect(await (await paneHost(cake, true)).paneHost()).toBe(cake);
  expect(await (await paneHost(cake, false)).paneHost()).toBeUndefined();
  expect(await (await paneHost(undefined, true)).paneHost()).toBeUndefined();
});

it('hands a check the host saw to the backend, and refuses a malformed one', async () => {
  const received: unknown[] = [];
  const client = await fixture({ paneSeen: (seen) => received.push(seen) });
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
  ])
    await expect(
      client.paneSeen(junk as Parameters<BackendClient['paneSeen']>[0]),
    ).rejects.toThrow();

  expect(received).toHaveLength(2);
});

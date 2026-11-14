import { afterEach, expect, it } from 'bun:test';
import { mkdtemp, realpath, rm } from 'node:fs/promises';
import { join } from 'node:path';

import type { LaunchTiming } from '../runtime/launch-timing';
import { connectBackend, startBackendControl } from './control';

const cleanup: (() => Promise<void>)[] = [];

afterEach(async () => {
  for (const close of cleanup.splice(0).reverse()) await close();
});

const fixture = async (received: LaunchTiming[]) => {
  const root = await realpath(await mkdtemp('/tmp/pbl-'));
  const database = join(root, 'state.sqlite');

  const control = await startBackendControl({
    root,
    database,
    origin: 'http://127.0.0.1:3141',
    assertOwner: async () => {},
    issueClaim: async () => ({ claim: 'fixture', expiresAt: Date.now() + 30_000 }),
    shutdown: async () => {},
    launchTiming: (timing) => received.push(timing),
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
  const client = await fixture(received);

  await client.reportLaunch({ steps: [['window', 240]], loginShell: 600 });
  expect(received).toEqual([{ steps: [['window', 240]], loginShell: 600 }]);

  const junk = { steps: [['/Users/owner/secret', 1]] } as unknown as LaunchTiming;

  await expect(client.reportLaunch(junk)).rejects.toThrow();
  expect(received).toHaveLength(1);
});

import { afterEach, expect, it } from 'bun:test';
import { mkdtemp, realpath, rm } from 'node:fs/promises';
import { join } from 'node:path';

import type { InstancesReport } from '../instances/check-report';
import { connectBackend, startBackendControl } from './control';

const cleanup: (() => Promise<void>)[] = [];

afterEach(async () => {
  for (const close of cleanup.splice(0).reverse()) await close();
});

const REPORT: InstancesReport = {
  self: { name: 'Cake', sharing: 'off', group: 'not linked' },
  members: [],
  nearby: [],
};

const fixture = async (instances?: () => Promise<InstancesReport>) => {
  const root = await realpath(await mkdtemp('/tmp/pbi-'));
  const database = join(root, 'state.sqlite');

  const control = await startBackendControl({
    root,
    database,
    origin: 'http://127.0.0.1:3141',
    assertOwner: async () => {},
    issueClaim: async () => ({ claim: 'fixture', expiresAt: Date.now() + 30_000 }),
    shutdown: async () => {},
    ...(instances ? { instances } : {}),
  });

  cleanup.push(async () => {
    await control.close();
    await rm(root, { recursive: true, force: true });
  });

  const client = await connectBackend({ root, database });

  if (!client) throw new Error('The fixture backend is not answering.');

  return client;
};

// Longer than the three seconds other control calls get, as a check waiting on an instance that's
// away takes.
it('waits for a slow instances check and reads its report', async () => {
  const client = await fixture(async () => {
    await Bun.sleep(3500);

    return REPORT;
  });

  expect(await client.instances()).toEqual(REPORT);
});

it('says so when this backend has no instances check', async () => {
  const client = await fixture();

  await expect(client.instances()).rejects.toThrow('The instances check is unavailable.');
});

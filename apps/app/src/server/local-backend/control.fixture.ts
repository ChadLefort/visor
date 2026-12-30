import { onTestFinished } from 'bun:test';
import { mkdir, mkdtemp, realpath, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import { connectBackend, startBackendControl } from './control';

type ControlInput = Parameters<typeof startBackendControl>[0];

type Services = Pick<
  ControlInput,
  | 'sharing'
  | 'appearance'
  | 'launchTiming'
  | 'instances'
  | 'instanceList'
  | 'usage'
  | 'mcpClients'
  | 'newRelease'
>;

const missing = () => {
  throw new Error('Not in this fixture.');
};

const missingAsync = async (): Promise<never> => missing();

export const fixtureServices: Services = {
  sharing: { share: missingAsync, unshare: missingAsync, status: missing },
  appearance: { read: missingAsync, choose: missingAsync },
  launchTiming: () => {},
  instances: missingAsync,
  instanceList: { next: missingAsync },
  usage: missingAsync,
  mcpClients: { list: missingAsync, create: missingAsync, revoke: missingAsync },
  newRelease: missing,
};

export const temporaryBackend = async () => {
  const root = await realpath(await mkdtemp('/tmp/pbc-'));
  const runtime = join(root, 'runtime');
  const http = Bun.serve({ hostname: '127.0.0.1', port: 0, fetch: () => new Response('fixture') });

  onTestFinished(async () => {
    await http.stop(true);
    await rm(root, { recursive: true, force: true });
  });

  return {
    root,
    database: join(root, 'state.sqlite'),
    runtime,
    descriptor: join(runtime, 'backend.json'),
    origin: `http://127.0.0.1:${http.port}`,
  };
};

export const writeDescriptor = async (
  { runtime, descriptor, database, origin }: Awaited<ReturnType<typeof temporaryBackend>>,
  instanceId = 'a'.repeat(64),
) => {
  const text = JSON.stringify({
    version: 1,
    instanceId,
    pid: process.pid,
    database,
    origin,
    token: 'b'.repeat(64),
  });

  await mkdir(runtime, { recursive: true, mode: 0o700 });
  await writeFile(descriptor, text, { mode: 0o600 });

  return text;
};

export const startControlFixture = async (
  overrides: Partial<ControlInput>,
  { callMs }: { callMs?: number } = {},
) => {
  const root = await realpath(await mkdtemp('/tmp/pbf-'));

  const control = await startBackendControl({
    ...fixtureServices,
    root,
    database: join(root, 'state.sqlite'),
    origin: 'http://127.0.0.1:3141',
    assertOwner: async () => {},
    issueClaim: async () => ({ claim: 'fixture', expiresAt: Date.now() + 30_000 }),
    shutdown: async () => {},
    ...overrides,
  });

  onTestFinished(async () => {
    await control.close();
    await rm(root, { recursive: true, force: true });
  });

  const client = await connectBackend({ root, callMs });

  if (!client) throw new Error('The fixture backend is not answering.');

  return { root, client, control };
};

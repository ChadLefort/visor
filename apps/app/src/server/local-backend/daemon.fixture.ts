import { mock } from 'bun:test';

import type { startDesktopApplication } from './application';

let markEnded = () => {};

const ended = new Promise<void>((resolve) => {
  markEnded = resolve;
});

const SERVER = '/fixture/server/server.js';

await mock.module(SERVER, () => ({ enableRuntimeRestart: () => {}, runtimeEnded: () => ended }));

const failToBind: typeof startDesktopApplication = async (_options, dependencies) => {
  await dependencies?.loadServer(SERVER);
  markEnded();
  await Promise.resolve();

  throw new Error('fixture port in use');
};

await mock.module('./application', () => ({ startDesktopApplication: failToBind }));
await mock.module('./log-file', () => ({ keepBackendLogRotated: () => {} }));

const { startBackendDaemon } = await import('./daemon');

await startBackendDaemon(['--resources', '/fixture']);

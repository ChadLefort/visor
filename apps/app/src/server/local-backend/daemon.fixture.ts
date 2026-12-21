import { mock } from 'bun:test';

import type { startDesktopApplication } from './application';

let markEnded = () => {};

const ended = new Promise<void>((resolve) => {
  markEnded = resolve;
});

const SERVER = '/fixture/server/server.js';

const unused = () => {
  throw new Error('The fixture server only starts and ends.');
};

await mock.module(SERVER, () => ({
  rejectUntrustedRequest: unused,
  securityHeaders: unused,
  clientAssetResponse: unused,
  framePageResponse: unused,
  isApiPath: unused,
  default: { fetch: unused },
  startRuntime: unused,
  getRuntimeConfig: unused,
  bindRuntimeListener: unused,
  onRuntimeClose: unused,
  closeRuntime: unused,
  enableRuntimeRestart: () => {},
  runtimeEnded: () => ended,
}));

const failToBind: typeof startDesktopApplication = async (_options, dependencies) => {
  await dependencies?.loadServer(SERVER);

  if (process.env.VISOR_FIXTURE_HOLD_OPEN) setInterval(() => {}, 60_000);
  else markEnded();

  await Promise.resolve();

  throw new Error('fixture port in use');
};

const { DesktopServerEntrySchema } = await import('./application');

await mock.module('./application', () => ({
  DesktopServerEntrySchema,
  startDesktopApplication: failToBind,
}));
await mock.module('./log-file', () => ({ keepBackendLogRotated: () => {} }));

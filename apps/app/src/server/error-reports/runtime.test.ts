import { expect, test } from 'bun:test';

import type { SettingsRepository } from '@/server/settings/repository';

import { createErrorReports } from './runtime';

const settings = (errorReports: boolean) =>
  ({
    read: async () => ({ settings: { errorReports } }),
    watch: () => () => {},
  }) as unknown as Pick<SettingsRepository, 'read' | 'watch'>;

const addresses = {
  VISOR_SENTRY_DSN_WEB: 'https://w@o1.ingest.sentry.io/2',
  VISOR_SENTRY_DSN_IOS: 'https://i@o1.ingest.sentry.io/3',
};

test('the environment is read once, as the backend starts', async () => {
  const env: NodeJS.ProcessEnv = { ...addresses };
  const reports = createErrorReports(settings(true), env);

  expect((await reports.status()).state).toBe('on');
  expect(reports.origin).toBe('https://o1.ingest.sentry.io');

  // Setup refreshing the shell's environment adds this to `process.env` while the backend runs.
  env.DO_NOT_TRACK = '1';
  env.VISOR_SENTRY_DSN_WEB = 'https://other@o9.ingest.sentry.io/9';

  expect((await reports.status()).state).toBe('on');
  expect(reports.origin).toBe('https://o1.ingest.sentry.io');

  await reports.close();
});

test('a variable set as the backend starts turns reports off for the clients and the page', async () => {
  const reports = createErrorReports(settings(true), {
    ...addresses,
    DISABLE_ERROR_REPORTING: '1',
  });

  expect(await reports.status()).toEqual({ state: 'blocked', variable: 'DISABLE_ERROR_REPORTING' });
  expect(reports.origin).toBeUndefined();

  await reports.close();
});

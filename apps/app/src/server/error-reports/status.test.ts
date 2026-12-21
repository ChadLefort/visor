import { expect, test } from 'bun:test';

import { errorReportsState, sentryOrigin } from './status';

const RELEASE = { name: '0.1.0 (abc123)', release: true };
const SOURCE = { name: 'abc123', release: false };

const ADDRESSES = {
  VISOR_SENTRY_DSN_SERVER: 'https://s@o1.ingest.de.sentry.io/1',
  VISOR_SENTRY_DSN_WEB: 'https://w@o1.ingest.de.sentry.io/2',
  VISOR_SENTRY_DSN_IOS: 'https://i@o1.ingest.de.sentry.io/3',
  VISOR_SENTRY_DSN_MAC: 'https://m@o1.ingest.de.sentry.io/4',
};

const state = (enabled: boolean | undefined, env: NodeJS.ProcessEnv = ADDRESSES) =>
  errorReportsState(enabled, SOURCE, env);

test('a run from source with no Sentry address has nothing to turn on', () => {
  expect(errorReportsState(true, SOURCE, {})).toEqual({ status: { state: 'unavailable' } });
  expect(state(true, { VISOR_SENTRY_DSN_WEB: 'not a url' })).toEqual({
    status: { state: 'unavailable' },
  });
  expect(state(true, { VISOR_SENTRY_DSN_WEB: 'http://a@host/1' })).toEqual({
    status: { state: 'unavailable' },
  });
});

test('a release build reports to its own addresses, and a run from source never does', () => {
  const { status, server } = errorReportsState(true, RELEASE, {});

  expect(status).toMatchObject({ state: 'on', release: 'visor@0.1.0 (abc123)' });
  expect(status.state === 'on' && Object.keys(status.dsn)).toEqual(['web', 'ios', 'mac']);
  expect(server?.dsn).toStartWith('https://');
  expect(errorReportsState(true, SOURCE, {}).status).toEqual({ state: 'unavailable' });
});

test('the environment overrides the built-in addresses, in a release build too', () => {
  const { status, server } = errorReportsState(true, RELEASE, ADDRESSES);

  expect(server?.dsn).toBe(ADDRESSES.VISOR_SENTRY_DSN_SERVER);
  expect(status).toMatchObject({
    dsn: {
      web: ADDRESSES.VISOR_SENTRY_DSN_WEB,
      ios: ADDRESSES.VISOR_SENTRY_DSN_IOS,
      mac: ADDRESSES.VISOR_SENTRY_DSN_MAC,
    },
  });
});

test('reports are off until the setting is on, and the server keeps its own address to itself', () => {
  expect(state(undefined).status).toEqual({ state: 'off' });
  expect(state(false).status).toEqual({ state: 'off' });
  expect(state(false).server).toBeUndefined();

  const { status, server } = state(true);

  expect(status).toEqual({
    state: 'on',
    release: 'visor@abc123',
    environment: 'development',
    dsn: {
      web: ADDRESSES.VISOR_SENTRY_DSN_WEB,
      ios: ADDRESSES.VISOR_SENTRY_DSN_IOS,
      mac: ADDRESSES.VISOR_SENTRY_DSN_MAC,
    },
  });
  expect(server).toEqual({
    dsn: ADDRESSES.VISOR_SENTRY_DSN_SERVER,
    release: 'visor@abc123',
    environment: 'development',
  });
});

test.each(['DO_NOT_TRACK', 'DISABLE_ERROR_REPORTING'])(
  'a set %s turns reports off whatever the setting says, and names itself',
  (variable) => {
    for (const value of ['1', 'true', 'yes']) {
      expect(state(true, { ...ADDRESSES, [variable]: value })).toEqual({
        status: { state: 'blocked', variable },
      });
    }
  },
);

test('empty, 0 and false leave the variables unset', () => {
  for (const value of ['', '0', 'false', 'FALSE', ' 0 ']) {
    expect(
      state(true, { ...ADDRESSES, DO_NOT_TRACK: value, DISABLE_ERROR_REPORTING: value }).status
        .state,
    ).toBe('on');
  }
});

test('a page may connect to Sentry only when reports could be on', () => {
  expect(sentryOrigin(false, ADDRESSES)).toBe('https://o1.ingest.de.sentry.io');
  expect(sentryOrigin(false, { ...ADDRESSES, DO_NOT_TRACK: '1' })).toBeUndefined();
  expect(sentryOrigin(false, {})).toBeUndefined();
  expect(sentryOrigin(true, {})).toStartWith('https://');
});

import { afterEach, beforeEach, expect, jest, test } from 'bun:test';

import { type ConnectorOptions, createDiscordConnector } from './connector';
import type { DiscordGateway } from './gateway';

const tokenRejected = Object.assign(new Error('An invalid token was provided.'), {
  code: 'TokenInvalid',
});

// Fails with each of `failures` in turn, then connects.
const connectorFailing = (...failures: Error[]) => {
  const life = { starts: 0, closes: 0 };

  const gateway = {
    start: async () => {
      life.starts++;

      const failure = failures.shift();

      if (failure) throw failure;

      return 'Visor#0001';
    },
    close: async () => {
      life.closes++;
    },
  } as unknown as DiscordGateway;

  const connector = createDiscordConnector({
    gateway,
    allowedUsers: [],
  } as unknown as ConnectorOptions);

  return { connector, life };
};

const flush = async () => {
  for (let turn = 0; turn < 20; turn++) await Promise.resolve();
};

beforeEach(() => jest.useFakeTimers());

afterEach(() => jest.useRealTimers());

test('start answers after the first try, and a failed connect tries again with backoff', async () => {
  const { connector, life } = connectorFailing(new Error('offline'), new Error('still offline'));

  await connector.start();
  expect(connector.status()).toMatchObject({ connected: false, error: 'offline' });

  jest.advanceTimersByTime(14_999);
  await flush();
  expect(life.starts).toBe(1);

  jest.advanceTimersByTime(1);
  await flush();
  expect(life.starts).toBe(2);
  expect(connector.status().error).toBe('still offline');

  jest.advanceTimersByTime(30_000);
  await flush();
  expect(life.starts).toBe(3);
  expect(connector.status()).toMatchObject({ connected: true, bot: 'Visor#0001' });
  expect(connector.status().error).toBeUndefined();
});

test('a rejected token waits for Settings instead of trying again', async () => {
  const { connector, life } = connectorFailing(tokenRejected);

  await connector.start();
  jest.advanceTimersByTime(10 * 60_000);
  await flush();

  expect(life.starts).toBe(1);
  expect(connector.status().error).toBe('An invalid token was provided.');
});

test('a connect Discord aborts is tried again like any other failure', async () => {
  const { connector, life } = connectorFailing(
    new DOMException('The operation was aborted.', 'AbortError'),
  );

  await connector.start();
  expect(connector.status()).toMatchObject({
    connected: false,
    error: 'The operation was aborted.',
  });

  jest.advanceTimersByTime(15_000);
  await flush();
  expect(life.starts).toBe(2);
  expect(connector.status()).toMatchObject({ connected: true, bot: 'Visor#0001' });
});

test('closing stops the next try', async () => {
  const { connector, life } = connectorFailing(new Error('offline'));

  await connector.start();
  await connector.close();
  jest.advanceTimersByTime(10 * 60_000);
  await flush();

  expect(life).toEqual({ starts: 1, closes: 1 });
});

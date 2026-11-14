// One contract for the app's control broker and the extension tests' fake backends, which answer
// with it, so a fake can't drift from what Visor does with the extension's polls and results.
import { afterEach, beforeEach, describe, expect, test } from 'bun:test';

import {
  EXTENSION_CLIENT_OPERATIONS,
  type ExtensionClientOperation,
} from '@visor/shared/browser-extension-client';
import {
  CONTROL_COMMAND_MS,
  type ExtensionControlAction,
  ExtensionControlGrantedSchema,
  type ExtensionControlOutput,
  ExtensionControlPollSchema,
  ExtensionControlRefusedError,
} from '@visor/shared/browser-extension-control';

import { createExtensionControl } from '../../../app/src/server/browser-extension/control';
import { nextTurn } from './broker.fixture';
import { controlBackend } from './control-backend.fixture';
import { controlFixture } from './worker.fixture';

type Command = NonNullable<ReturnType<typeof ExtensionControlPollSchema.parse>['command']>;

type Report = { grantId: string; id: string; output: ExtensionControlOutput };

/** A broker as the extension and the agent reach it; a poll it refuses is `'refused'`. */
type Broker = {
  grant: () => Promise<string>;
  send: (
    grantId: string,
    action: ExtensionControlAction,
  ) => Promise<{ outcome: Promise<ExtensionControlOutput> }>;
  poll: (grantId: string, renew?: boolean) => Promise<Command | null | 'refused'>;
  report: (result: Report) => Promise<boolean>;
  close: () => Promise<void> | void;
};

const origin = 'http://localhost:3141';
const key = 'chat:1';
const snapshot = { type: 'snapshot' } as const;
const text = { type: 'text', text: 'Fixture page' } as const;

const image = {
  type: 'image',
  mimeType: 'image/png',
  data: `iVBORw0KGgo${'A'.repeat(21)}`,
} as const;

const refusal = (error: unknown) => {
  if (error instanceof ExtensionControlRefusedError) return 'refused' as const;

  throw error;
};

const appBroker = (now: () => number): Broker => {
  const broker = createExtensionControl({ now });
  const pairingId = crypto.randomUUID();

  return {
    grant: async () =>
      (await broker.grant({ pairingId, origin, key, authorized: async () => true })).grantId,
    send: async (grantId, action) => {
      const outcome = broker.execute(origin, key, grantId, action);

      outcome.catch(() => {});
      await nextTurn();

      return { outcome };
    },
    poll: (grantId, renew = false) =>
      broker.poll(pairingId, grantId, { renew }).then(({ command }) => command, refusal),
    report: (result) =>
      broker.result(pairingId, result).then(
        () => true,
        (error: unknown) => {
          refusal(error);

          return false;
        },
      ),
    close: () => broker.close(),
  };
};

/** A fake backend's routes, reached over `post`, with the agent's side its `queue`. */
const routes = (
  post: (operation: ExtensionClientOperation, body: unknown) => Promise<Response>,
  queue: (action: ExtensionControlAction) => Promise<{ outcome: Promise<ExtensionControlOutput> }>,
  close: () => Promise<void> | void,
): Broker => ({
  grant: async () =>
    ExtensionControlGrantedSchema.parse(
      await (await post('control-grant', { origin, key, approve: true })).json(),
    ).grantId,
  // A fake's agent sends to the grant it made last, which is the only one here.
  send: (_grantId, action) => queue(action),
  poll: async (grantId, renew = false) => {
    const response = await post('control-poll', renew ? { grantId, renew } : { grantId });

    if (response.status === 503) return 'refused';

    return ExtensionControlPollSchema.parse(await response.json()).command;
  },
  report: async (result) => (await post('control-result', result)).ok,
  close,
});

const brokers: Record<string, (now: () => number) => Broker> = {
  'the app broker': appBroker,
  'the fake for the worker': (now) => {
    const f = controlFixture({ now });

    return routes(
      (operation, body) =>
        f.fetcher(new URL(EXTENSION_CLIENT_OPERATIONS[operation].path, origin), {
          method: 'POST',
          body: JSON.stringify(body),
        }),
      f.queue,
      f.close,
    );
  },
  'the fake for the loaded extension': (now) => {
    const backend = controlBackend({ now });

    return routes(
      (operation, body) =>
        fetch(new URL(EXTENSION_CLIENT_OPERATIONS[operation].path, backend.server.url), {
          method: 'POST',
          headers: {
            authorization: `Bearer ${backend.token}`,
            'content-type': 'application/json',
          },
          body: JSON.stringify(body),
        }),
      backend.broker.queue,
      backend.close,
    );
  },
};

describe.each(Object.keys(brokers))('%s', (name) => {
  let time = 0;
  let broker: Broker;

  const command = async (grantId: string) => {
    const polled = await broker.poll(grantId);

    if (!polled || polled === 'refused') throw new Error(`No command: ${polled}`);

    return polled;
  };

  beforeEach(() => {
    time = Date.now();

    const create = brokers[name];

    if (!create) throw new Error(`No broker named ${name}`);

    broker = create(() => time);
  });

  afterEach(() => broker.close());

  test('a command’s deadline runs from when it was sent, not when it was handed out', async () => {
    const grantId = await broker.grant();
    const sent = time;

    await broker.send(grantId, snapshot);
    time += CONTROL_COMMAND_MS - 1;
    expect(await command(grantId)).toMatchObject({
      grantId,
      expiresAt: sent + CONTROL_COMMAND_MS,
      action: snapshot,
    });
  });

  test('a command its deadline passes before a poll is never handed out', async () => {
    const grantId = await broker.grant();
    const { outcome } = await broker.send(grantId, snapshot);

    time += CONTROL_COMMAND_MS;
    expect(await broker.poll(grantId)).toBeNull();
    expect(await outcome).toEqual({ type: 'error', code: 'refused' });
  });

  test('a command is handed out once', async () => {
    const grantId = await broker.grant();

    await broker.send(grantId, snapshot);
    await command(grantId);
    expect(await broker.poll(grantId)).toBeNull();
  });

  test('a renewal never hands out a command', async () => {
    const grantId = await broker.grant();

    await broker.send(grantId, snapshot);
    expect(await broker.poll(grantId, true)).toBeNull();
    expect(await command(grantId)).toMatchObject({ action: snapshot });
  });

  test('a grant holds one pending command at a time', async () => {
    const grantId = await broker.grant();
    const first = await broker.send(grantId, snapshot);
    const second = await broker.send(grantId, snapshot);

    await expect(second.outcome).rejects.toThrow(ExtensionControlRefusedError);

    const { id } = await command(grantId);

    expect(await broker.report({ grantId, id, output: text })).toBe(true);
    expect(await first.outcome).toEqual(text);
    expect(await broker.poll(grantId)).toBeNull();
  });

  test('a result counts only for the command handed out, in kind, and once', async () => {
    const grantId = await broker.grant();
    const { outcome } = await broker.send(grantId, snapshot);

    expect(await broker.report({ grantId, id: crypto.randomUUID(), output: text })).toBe(false);

    const { id } = await command(grantId);

    expect(await broker.report({ grantId, id: crypto.randomUUID(), output: text })).toBe(false);
    expect(await broker.report({ grantId, id, output: image })).toBe(false);
    expect(await broker.report({ grantId, id, output: text })).toBe(true);
    expect(await outcome).toEqual(text);
    expect(await broker.report({ grantId, id, output: text })).toBe(false);
  });

  test('a result after the command’s deadline is refused', async () => {
    const grantId = await broker.grant();

    await broker.send(grantId, snapshot);

    const { id } = await command(grantId);

    time += CONTROL_COMMAND_MS;
    expect(await broker.report({ grantId, id, output: text })).toBe(false);
  });

  test('a grant it never made is refused', async () => {
    await broker.grant();
    expect(await broker.poll(crypto.randomUUID())).toBe('refused');
  });
});

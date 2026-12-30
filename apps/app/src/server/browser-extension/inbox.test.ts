import { afterEach, expect, setSystemTime, test, vi } from 'bun:test';
import { setImmediate as nextTurn } from 'node:timers/promises';

import {
  EXTENSION_DELIVERY_ERRORS,
  EXTENSION_RECEIVER_POLICY,
} from '@visor/shared/browser/browser-extension';
import type { ExtensionDelivery } from '@visor/shared/browser/browser-extension';
import { eventually } from '@visor/testing/eventually.fixture';

import { createExtensionInbox } from './inbox';

afterEach(() => {
  vi.useRealTimers();
  setSystemTime();
});

const advance = (ms: number) => {
  setSystemTime(Date.now() + ms);
};

const allowed = async () => true;
const receiver = (key: string | null = 'chat:1') => ({ id: crypto.randomUUID(), key });

const capture = (key = 'chat:1'): ExtensionDelivery => ({
  id: crypto.randomUUID(),
  key,
  pick: {
    kind: 'view',
    url: 'https://fixture.test/page',
    title: 'Fixture',
    image: 'iVBORw0KGgoAAAAAAAAA',
    size: { width: 800, height: 600 },
  },
});

const queued = (inbox: ReturnType<typeof createExtensionInbox>, id: string, session = 'session') =>
  eventually(
    async () => {
      const result = await inbox.poll(session, id);

      return result.captures.length ? result : undefined;
    },
    { message: 'Expected a queued capture.' },
  );

type Inbox = ReturnType<typeof createExtensionInbox>;

type Receiver = ReturnType<typeof receiver>;

const deliversTo = async (
  inbox: Inbox,
  input: ExtensionDelivery,
  target: Receiver,
  others: Receiver[],
) => {
  const delivery = inbox.deliver(input, allowed);

  expect((await queued(inbox, target.id)).captures).toEqual([input]);

  for (const other of others) {
    expect((await inbox.poll('session', other.id)).captures).toEqual([]);
  }

  await inbox.acknowledge('session', { receiverId: target.id, id: input.id });
  expect(await delivery).toEqual({ id: input.id, delivered: true });
};

test('delivery waits for the window showing its conversation to acknowledge and duplicate delivery is idempotent', async () => {
  const inbox = createExtensionInbox();
  const first = receiver();
  const second = receiver('chat:2');

  inbox.register('session', first, allowed);
  inbox.register('session', second, allowed);

  const input = capture();
  let settled = false;

  const delivery = inbox.deliver(input, allowed).then((result) => {
    settled = true;

    return result;
  });

  const duplicate = inbox.deliver(input, allowed);

  expect((await queued(inbox, first.id)).captures).toEqual([input]);
  expect((await inbox.poll('session', second.id)).captures).toEqual([]);
  expect(settled).toBe(false);
  await expect(
    inbox.acknowledge('session', { receiverId: second.id, id: input.id }),
  ).rejects.toThrow();
  await inbox.acknowledge('session', { receiverId: first.id, id: input.id });
  expect(await delivery).toEqual({ id: input.id, delivered: true });
  expect(await duplicate).toEqual(await delivery);
  inbox.close();
});

test('of two windows showing a conversation, the one that opened it last takes its captures', async () => {
  setSystemTime(100);

  const inbox = createExtensionInbox();
  const first = receiver();
  const second = receiver();

  inbox.register('session', first, allowed);
  advance(100);
  inbox.register('session', second, allowed);
  await deliversTo(inbox, capture(), second, [first]);
  advance(100);
  inbox.register('session', { ...first, key: 'chat:2' }, allowed);
  advance(100);
  inbox.register('session', first, allowed);
  await deliversTo(inbox, capture(), first, [second]);
  advance(100);
  inbox.register('session', second, allowed);
  await deliversTo(inbox, capture(), first, [second]);
  inbox.close();
});

test('a lone window takes captures for any conversation, which wait there until it is opened', async () => {
  const inbox = createExtensionInbox();
  const target = receiver(null);

  inbox.register('session', target, allowed);
  await deliversTo(inbox, capture(), target, []);
  inbox.register('session', { ...target, key: 'chat:2' }, allowed);
  await deliversTo(inbox, capture(), target, []);
  inbox.close();
});

test('several windows that do not show the conversation leave its capture without a receiver', async () => {
  const inbox = createExtensionInbox();

  inbox.register('session', receiver(null), allowed);
  inbox.register('session', receiver('chat:2'), allowed);
  await expect(inbox.deliver(capture(), allowed)).rejects.toThrow(
    EXTENSION_DELIVERY_ERRORS.receiverMissing,
  );
  inbox.close();
});

test('missing, expired, closed and other-session receivers cannot receive captures', async () => {
  setSystemTime(100);

  const inbox = createExtensionInbox();
  const target = receiver();

  await expect(inbox.deliver(capture(), allowed)).rejects.toThrow(
    EXTENSION_DELIVERY_ERRORS.receiverMissing,
  );
  inbox.register('session', target, allowed);
  expect(() => inbox.register('other', target, allowed)).toThrow('another session');
  await expect(inbox.poll('other', target.id)).rejects.toThrow();
  advance(8000);
  await expect(inbox.deliver(capture(), allowed)).rejects.toThrow(
    EXTENSION_DELIVERY_ERRORS.receiverMissing,
  );
  inbox.register('session', target, allowed);

  const pending = inbox.deliver(capture(), allowed).catch((error: unknown) => error);

  await queued(inbox, target.id);
  inbox.unregister('session', target.id);
  expect(await pending).toBeInstanceOf(Error);
  inbox.close();
  expect(() => inbox.register('session', target, allowed)).toThrow();
});

test('an unacknowledged capture expires rather than reporting successful enqueue', async () => {
  vi.useFakeTimers();

  const inbox = createExtensionInbox();
  const target = receiver();

  inbox.register('session', target, allowed);

  const delivery = inbox.deliver(capture(), allowed).catch((error: unknown) => error);

  await nextTurn();
  expect((await inbox.poll('session', target.id)).captures).toHaveLength(1);
  vi.advanceTimersByTime(EXTENSION_RECEIVER_POLICY.leaseMs);
  expect(await delivery).toMatchObject({
    message: expect.stringContaining('did not acknowledge'),
  });
  inbox.close();
});

test('full drafts fail delivery instead of being acknowledged as imported', async () => {
  const inbox = createExtensionInbox();
  const target = receiver();
  const input = capture();

  inbox.register('session', target, allowed);

  const result = inbox.deliver(input, allowed).catch((error: unknown) => error);

  await queued(inbox, target.id);
  await inbox.acknowledge('session', { receiverId: target.id, id: input.id, error: 'full' });
  expect(await result).toMatchObject({
    code: 'stale',
    message: expect.stringContaining('draft is full'),
  });
  expect((await inbox.poll('session', target.id)).captures).toEqual([]);
  inbox.close();
});

test.each(['pairing', 'session'] as const)(
  'rechecks %s authority before polling and acknowledgment',
  async (authority) => {
    const inbox = createExtensionInbox();
    const target = receiver();
    const input = capture();
    let active = true;
    const authorized = async () => active;

    inbox.register('session', target, authority === 'session' ? authorized : allowed);

    const result = inbox
      .deliver(input, authority === 'pairing' ? authorized : allowed)
      .catch((error: unknown) => error);

    await queued(inbox, target.id);
    active = false;
    await expect(
      inbox.acknowledge('session', { receiverId: target.id, id: input.id }),
    ).rejects.toThrow();
    expect(await result).toBeInstanceOf(Error);
    expect((await inbox.poll('session', target.id)).captures).toEqual([]);
    inbox.close();
  },
);

test('disconnect and reconnect with the same receiver ID cannot revive a pending delivery', async () => {
  const inbox = createExtensionInbox();
  const target = receiver();
  const input = capture();
  let resume: (() => void) | undefined;
  let delayed = false;
  const checking = Promise.withResolvers<void>();

  const authorized = async () => {
    if (delayed) {
      checking.resolve();
      await new Promise<void>((resolve) => {
        resume = resolve;
      });
    }

    return true;
  };

  inbox.register('session', target, allowed);

  const result = inbox.deliver(input, authorized).catch((error: unknown) => error);

  await queued(inbox, target.id);
  delayed = true;

  const poll = inbox.poll('session', target.id);

  await checking.promise;
  inbox.unregister('session', target.id);
  inbox.register('session', target, allowed);
  resume?.();
  expect((await poll).captures).toEqual([]);
  expect(await result).toBeInstanceOf(Error);
  inbox.close();
});

test('pending screenshot memory and receiver count are bounded; cancellation frees capacity', async () => {
  const inbox = createExtensionInbox();
  const target = receiver();

  inbox.register('session', target, allowed);

  for (let index = 0; index < 7; index++) inbox.register('session', receiver(null), allowed);

  expect(() => inbox.register('session', receiver(null), allowed)).toThrow('Too many');

  const controller = new AbortController();

  const pending = Array.from({ length: 4 }, () =>
    inbox.deliver(capture(), allowed, controller.signal).catch((error: unknown) => error),
  );

  await queued(inbox, target.id);
  await expect(inbox.deliver(capture(), allowed)).rejects.toThrow('Too many');
  controller.abort();
  expect((await Promise.all(pending)).every((result) => result instanceof Error)).toBe(true);
  expect((await inbox.poll('session', target.id)).captures).toEqual([]);
  inbox.close();
});

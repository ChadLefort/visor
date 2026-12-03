import { expect, test } from 'bun:test';

import type { ExtensionDelivery } from '@visor/shared/browser/browser-extension';
import { eventually } from '@visor/testing/eventually.fixture';

import { createExtensionInbox } from './inbox';

const allowed = async () => true;
const receiver = () => ({ id: crypto.randomUUID(), name: 'Fixture desktop' });

const capture = (receiverId: string): ExtensionDelivery => ({
  id: crypto.randomUUID(),
  key: 'chat:1',
  receiverId,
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

test('delivery waits for the selected receiver acknowledgment and duplicate delivery is idempotent', async () => {
  const inbox = createExtensionInbox();
  const first = receiver();
  const second = receiver();

  inbox.register('session', first, allowed);
  inbox.register('session', second, allowed);

  const input = capture(first.id);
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
  expect(await inbox.deliver(input, allowed)).toEqual(await delivery);
  await inbox.acknowledge('session', { receiverId: first.id, id: input.id });
  await expect(inbox.deliver({ ...input, key: 'chat:2' }, allowed)).rejects.toThrow('different');
  inbox.close();
});

test('missing, expired, closed and other-session receivers cannot receive captures', async () => {
  let time = 100;
  const inbox = createExtensionInbox(() => time);
  const target = receiver();

  await expect(inbox.deliver(capture(target.id), allowed)).rejects.toThrow('Open');
  inbox.register('session', target, allowed);
  expect(() => inbox.register('other', target, allowed)).toThrow('another session');
  await expect(inbox.poll('other', target.id)).rejects.toThrow();
  time += 8000;
  expect(inbox.receivers()).toEqual([]);
  await expect(inbox.deliver(capture(target.id), allowed)).rejects.toThrow();
  inbox.register('session', target, allowed);

  const pending = inbox.deliver(capture(target.id), allowed).catch((error: unknown) => error);

  await queued(inbox, target.id);
  inbox.unregister('session', target.id);
  expect(await pending).toBeInstanceOf(Error);
  inbox.close();
  expect(() => inbox.register('session', target, allowed)).toThrow();
});

test('an unacknowledged capture expires rather than reporting successful enqueue', async () => {
  const inbox = createExtensionInbox();
  const target = receiver();

  inbox.register('session', target, allowed);
  await expect(inbox.deliver(capture(target.id), allowed)).rejects.toThrow('did not acknowledge');
  expect(inbox.receivers()).toEqual([]);
  inbox.close();
});

test('full drafts fail delivery instead of being acknowledged as imported', async () => {
  const inbox = createExtensionInbox();
  const target = receiver();
  const input = capture(target.id);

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
    const input = capture(target.id);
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
  const input = capture(target.id);
  let resume: (() => void) | undefined;
  let delayed = false;

  const authorized = async () => {
    if (delayed) {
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

  await Bun.sleep(1);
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

  for (let index = 0; index < 7; index++) inbox.register('session', receiver(), allowed);

  expect(() => inbox.register('session', receiver(), allowed)).toThrow('Too many');

  const controller = new AbortController();

  const pending = Array.from({ length: 4 }, () =>
    inbox.deliver(capture(target.id), allowed, controller.signal).catch((error: unknown) => error),
  );

  await queued(inbox, target.id);
  await expect(inbox.deliver(capture(target.id), allowed)).rejects.toThrow('Too many');
  controller.abort();
  expect((await Promise.all(pending)).every((result) => result instanceof Error)).toBe(true);
  expect((await inbox.poll('session', target.id)).captures).toEqual([]);
  inbox.close();
});

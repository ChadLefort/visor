import { afterEach, expect, test } from 'bun:test';

import { EXTENSION_RECEIVER_POLICY } from '@visor/shared/browser/browser-extension';
import type { ExtensionDelivery } from '@visor/shared/browser/browser-extension';

import { addPick, clearPicks, pendingPicks } from '../picks';
import { createExtensionDraftReceiver } from './draft-receiver';

const receiverId = crypto.randomUUID();

const delivery = (): ExtensionDelivery => ({
  id: crypto.randomUUID(),
  key: 'extension-fixture',
  receiverId,
  pick: {
    kind: 'view',
    url: 'https://fixture.test/page',
    title: 'Fixture',
    image: 'iVBORw0KGgoAAAAAAAAA',
    size: { width: 800, height: 600 },
  },
});

afterEach(() => {
  clearPicks('extension-fixture');
  clearPicks('other-conversation');
});

test('adds a capture to the chosen draft without needing its composer mounted', async () => {
  const receive = createExtensionDraftReceiver();
  const capture = delivery();

  expect(await receive(capture, receiverId, () => true)).toBeUndefined();
  expect(pendingPicks(capture.key).map(({ pick }) => pick)).toEqual([capture.pick]);
  expect(await receive(capture, receiverId, () => true)).toBeUndefined();
  expect(pendingPicks(capture.key)).toHaveLength(1);
  clearPicks(capture.key);
  expect(await receive(capture, receiverId, () => true)).toBeUndefined();
  expect(pendingPicks(capture.key)).toEqual([]);
  expect(await receive({ ...capture, key: 'other-conversation' }, receiverId, () => true)).toBe(
    'invalid',
  );
  expect(pendingPicks('other-conversation')).toEqual([]);
});

test('refuses full drafts without evicting picks and permits retry after the owner removes one', async () => {
  const receive = createExtensionDraftReceiver();
  const capture = delivery();

  for (let count = 0; count < 4; count++) addPick(capture.key, capture.pick);

  const before = pendingPicks(capture.key);

  expect(await receive(capture, receiverId, () => true)).toBe('full');
  expect(pendingPicks(capture.key)).toBe(before);
  clearPicks(capture.key);
  expect(await receive(capture, receiverId, () => true)).toBeUndefined();
  expect(pendingPicks(capture.key)).toHaveLength(1);
});

test('rejects malformed payloads, another receiver, signout and late unmount during hashing', async () => {
  const receive = createExtensionDraftReceiver();
  const capture = delivery();

  expect(
    await receive(
      { ...capture, pick: { ...capture.pick, image: 'invalid' } },
      receiverId,
      () => true,
    ),
  ).toBe('invalid');
  expect(await receive(capture, crypto.randomUUID(), () => true)).toBe('invalid');
  expect(await receive(capture, receiverId, () => false)).toBe('closed');

  let active = true;
  const pending = receive(capture, receiverId, () => active);

  active = false;
  expect(await pending).toBe('closed');
  expect(pendingPicks(capture.key)).toEqual([]);
});

test('receipt pressure is busy rather than a full draft and releases after retention', async () => {
  let now = 0;
  const receive = createExtensionDraftReceiver(() => now);

  for (let count = 0; count < EXTENSION_RECEIVER_POLICY.receipts; count++) {
    expect(await receive(delivery(), receiverId, () => true)).toBeUndefined();
    clearPicks('extension-fixture');
  }

  const capture = delivery();

  expect(await receive(capture, receiverId, () => true)).toBe('busy');
  expect(pendingPicks(capture.key)).toHaveLength(0);
  now += EXTENSION_RECEIVER_POLICY.receiptMs;
  expect(await receive(capture, receiverId, () => true)).toBeUndefined();
  expect(pendingPicks(capture.key)).toHaveLength(1);
});

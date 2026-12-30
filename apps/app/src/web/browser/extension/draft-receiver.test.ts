import { afterEach, expect, test } from 'bun:test';

import { EXTENSION_RECEIVER_POLICY } from '@visor/shared/browser/browser-extension';
import type { ExtensionDelivery } from '@visor/shared/browser/browser-extension';

import { pendingPicks } from '../picks';
import { clearPicks } from '../picks.fixture';
import { createExtensionDraftReceiver } from './draft-receiver';

const delivery = (): ExtensionDelivery => ({
  id: crypto.randomUUID(),
  key: 'extension-fixture',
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
});

test('adds a capture to the chosen draft without needing its composer mounted', () => {
  const receive = createExtensionDraftReceiver();
  const capture = delivery();

  expect(receive(capture, () => true)).toBeUndefined();
  expect(pendingPicks(capture.key).map(({ pick }) => pick)).toEqual([capture.pick]);
  expect(receive(capture, () => true)).toBeUndefined();
  expect(pendingPicks(capture.key)).toHaveLength(1);
  clearPicks(capture.key);
  expect(receive(capture, () => true)).toBeUndefined();
  expect(pendingPicks(capture.key)).toEqual([]);
});

test('rejects malformed payloads and captures after signout', () => {
  const receive = createExtensionDraftReceiver();
  const capture = delivery();

  expect(receive({ ...capture, pick: { ...capture.pick, image: 'invalid' } }, () => true)).toBe(
    'invalid',
  );
  expect(receive(capture, () => false)).toBe('closed');

  expect(pendingPicks(capture.key)).toEqual([]);
});

test('forgets a capture once its receipt runs out', () => {
  let now = 0;
  const receive = createExtensionDraftReceiver(() => now);
  const capture = delivery();

  expect(receive(capture, () => true)).toBeUndefined();
  now += EXTENSION_RECEIVER_POLICY.receiptMs;
  expect(receive(capture, () => true)).toBeUndefined();
  expect(pendingPicks(capture.key)).toHaveLength(2);
});

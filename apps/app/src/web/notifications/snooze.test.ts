import { expect, test } from 'bun:test';

import { snoozeMenuItem } from './snooze';

test('Snooze opens the picker; Unsnooze remains immediate', () => {
  const requests: unknown[] = [];
  let opened = false;

  const openPicker = () => {
    opened = true;
  };

  const menu = snoozeMenuItem({ key: 'PROJ-1' }, (request) => requests.push(request), openPicker);

  menu.onAction?.();
  expect(opened).toBe(true);
  expect(requests).toEqual([]);

  const unsnooze = snoozeMenuItem(
    { key: 'PROJ-1', snoozedUntil: new Date(Date.now() + 3_600_000).toISOString() },
    (request) => requests.push(request),
    openPicker,
  );

  expect(unsnooze.label).toBe('Unsnooze');
  unsnooze.onAction?.();
  expect(requests.at(-1)).toEqual({ key: 'PROJ-1', seconds: null });
  expect(snoozeMenuItem({ key: 'PROJ-1' }, () => {}, openPicker, true).isDisabled).toBe(true);
});

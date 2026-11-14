import { expect, test } from 'bun:test';

import {
  closeOpenSheets,
  openReporter,
  openSheet,
  registerSheet,
  sheetTitle,
  trackOpenSheet,
} from './sheet-registry';

test('a swipe opens the first sheet on its side, and none once they go', () => {
  const opened: string[] = [];

  const first = registerSheet({
    side: 'left',
    title: 'Tickets',
    open: () => opened.push('top bar'),
  });

  const second = registerSheet({
    side: 'left',
    title: 'Tickets',
    open: () => opened.push('conversation'),
  });

  const right = registerSheet({
    side: 'right',
    title: 'Run details',
    open: (from) => opened.push(`details ${from}`),
  });

  openSheet('left', -200);
  openSheet('right', 120);
  expect(opened).toEqual(['top bar', 'details 120']);

  first();
  openSheet('left', -200);
  expect(opened.at(-1)).toBe('conversation');

  second();
  right();
  expect(sheetTitle('left')).toBeUndefined();
  expect(sheetTitle('right')).toBeUndefined();
});

test('only a sheet its parent controls tells the parent it opened', () => {
  const parent = () => {};

  expect(openReporter(undefined, parent)).toBeUndefined();
  expect(openReporter(false, parent)).toBe(parent);
  expect(openReporter(true, parent)).toBe(parent);
});

test('navigating closes whatever sheets are open, and knows when none were', () => {
  const closed: string[] = [];
  const stop = trackOpenSheet(() => closed.push('tickets'));

  expect(closeOpenSheets()).toBe(true);
  expect(closed).toEqual(['tickets']);

  stop();
  expect(closeOpenSheets()).toBe(false);
});

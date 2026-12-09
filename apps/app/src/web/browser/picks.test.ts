import { afterEach, expect, test } from 'bun:test';

import { MAX_PICKS } from '@visor/shared/browser/browser-pick';
import type { BrowserPick } from '@visor/shared/browser/browser-pick';

import { addPick, pendingPicks } from './picks';
import { clearPicks } from './picks.fixture';

const pick = (title: string): BrowserPick => ({
  kind: 'view',
  url: 'https://fixture.test/page',
  title,
  image: 'iVBORw0KGgoAAAAAAAAA',
  size: { width: 800, height: 600 },
});

afterEach(() => clearPicks('picks-fixture'));

test('a full draft refuses another pick and keeps every earlier one', () => {
  const titles = Array.from({ length: MAX_PICKS }, (_, index) => `Pick ${index}`);

  for (const title of titles) expect(addPick('picks-fixture', pick(title))).toBe(true);

  expect(addPick('picks-fixture', pick('One too many'))).toBe(false);
  expect(pendingPicks('picks-fixture').map((item) => item.pick.title)).toEqual(titles);
});

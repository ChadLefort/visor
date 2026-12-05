import { expect, test } from 'bun:test';

import { chromeFixture } from '../testing/chrome.fixture';
import { createCapture } from './screenshot';

test('a closed tab and window leave no epoch behind', () => {
  const capture = createCapture(chromeFixture().api);

  capture.updated(1);
  capture.updated(3);
  capture.activated(10);
  capture.activated(20);
  capture.tabClosed(1);
  capture.windowClosed(10);

  expect(capture.epoch(1, 10)).toBe('0:0');
  expect(capture.epoch(3, 20)).toBe('1:1');
});

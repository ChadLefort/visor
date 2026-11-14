import { expect, it } from 'bun:test';

import { fitPaneWidth } from './state';

it('fits a previously dragged browser width when navigation takes more conversation space', () => {
  expect(fitPaneWidth(undefined, 660)).toBeUndefined();
  expect(fitPaneWidth(780, 0)).toBe(780);
  expect(fitPaneWidth(780, 1115)).toBe(695);
  expect(fitPaneWidth(780, 660)).toBe(330);
  expect(fitPaneWidth(780, 1440)).toBe(780);
  expect(fitPaneWidth(340, 1115)).toBe(340);
});

it('leaves the conversation its room beside the device panel too', () => {
  expect(fitPaneWidth(780, 1440, 400)).toBe(620);
  expect(fitPaneWidth(780, 900, 400)).toBe(250);
  expect(fitPaneWidth(780, 300, 400)).toBe(0);
});

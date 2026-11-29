import { expect, it } from 'bun:test';

import { clampSidebarWidth } from './sidebar-widths';

it('bounds stored widths and reserves room for the conversation', () => {
  expect(clampSidebarWidth('navigation', Number.NaN)).toBe(320);
  expect(clampSidebarWidth('navigation', Infinity)).toBe(320);
  expect(clampSidebarWidth('navigation', -100)).toBe(220);
  expect(clampSidebarWidth('navigation', 900)).toBe(480);
  expect(clampSidebarWidth('details', 900, 302)).toBe(302);
  expect(clampSidebarWidth('details', 450, 200)).toBe(300);
  expect(clampSidebarWidth('details', 300.6)).toBe(301);
});

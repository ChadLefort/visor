/** @vitest-environment happy-dom */
import { expect, test } from 'bun:test';

import { desktopBrowserMarker } from '@visor/shared/browser/browser-marker';

import { startPage } from './start-page';

test("a view's first page carries its tab's marker as its title, in a head written out", () => {
  const html = startPage('tab-<1>');
  const page = new DOMParser().parseFromString(html, 'text/html');

  expect(page.title).toBe(desktopBrowserMarker('tab-<1>'));
  expect(html).toContain('<head>');
});

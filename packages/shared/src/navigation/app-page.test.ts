import { expect, it } from 'bun:test';

import { isAppPage } from './app-page';
import cases from './app-page.fixtures.json';

it("keeps a page on this app's origin and refuses one a browser could read as another host", () => {
  for (const { name, page, kept } of cases) expect(isAppPage(page), name).toBe(kept);
});

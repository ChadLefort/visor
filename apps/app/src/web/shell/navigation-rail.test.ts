import { expect, test } from 'bun:test';

import { navigationWidthFor } from '@visor/shared/appearance/sidebar-widths';

test('the rail stylesheets draw the rail as wide as the tree width math assumes', async () => {
  const css = await Bun.file(`${import.meta.dir}/assets/navigation-rail.css`).text();

  expect(css).toContain(`--navigation-rail-width: ${navigationWidthFor(0)}px;`);
});

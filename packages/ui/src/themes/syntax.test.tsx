import { expect, it } from 'bun:test';

import { reloadWith } from '@visor/testing/memory-storage.fixture';
import { renderToStaticMarkup } from 'react-dom/server';

it('highlights code in the theme cached under the earlier key before any theme is drawn', async () => {
  const earlier = { css: ':root{--bg-solid:#fff}', syntax: 'github-light', scheme: 'light' };

  const { module } = await reloadWith(
    { 'visor:theme': JSON.stringify(earlier) },
    (query): Promise<typeof import('./syntax')> => import(`./syntax.ts${query}`),
  );

  let shown: unknown;

  const Probe = () => {
    shown = module.useSyntaxTheme();

    return null;
  };

  renderToStaticMarkup(<Probe />);
  expect(shown).toEqual({ theme: 'github-light', themeType: 'light' });
});

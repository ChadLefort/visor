import { expect, it } from 'bun:test';

import { reloadWith } from '@visor/testing/memory-storage.fixture';
import { renderToStaticMarkup } from 'react-dom/server';

import type * as SyntaxModule from './syntax';

it('highlights code in the cached theme before any theme is drawn', async () => {
  const cached = { css: ':root{--bg-solid:#fff}', syntax: 'github-light', scheme: 'light' };

  const { module } = await reloadWith(
    { 'visor:themes:cache': JSON.stringify({ state: cached, version: 1 }) },
    (query): Promise<typeof SyntaxModule> => import(`./syntax.ts${query}`),
  );

  let shown: unknown;

  const Probe = () => {
    shown = module.useSyntaxTheme();

    return null;
  };

  renderToStaticMarkup(<Probe />);
  expect(shown).toEqual({ theme: 'github-light', themeType: 'light' });
});

/** @vitest-environment happy-dom */
import { expect, it } from 'bun:test';

import { screen } from '@testing-library/react';
import { dashboard } from '@visor/shared/home/dashboard.fixture';
import { createRef } from 'react';

import { renderWebComponent } from '~/web/testing/render.fixture';

import { BrowserAddress } from './BrowserAddress';

const CASES = [
  ['portal gun', 'https://search.brave.com/search?q=portal%20gun'],
  ['localhost:3000', 'http://localhost:3000'],
] as const;

it.each(CASES)('Return on %s goes to %s', async (typed, address) => {
  const opened: string[] = [];

  const { user } = await renderWebComponent(
    <BrowserAddress
      url=""
      field={createRef()}
      onNavigate={(url) => opened.push(url)}
      onBack={() => {}}
      onForward={() => {}}
      onReload={() => {}}
    />,
    { dashboard: { ...dashboard, browser: { searchEngine: 'brave' } } },
  );

  await user.type(screen.getByRole('combobox', { name: 'Browser address' }), `${typed}{Enter}`);
  expect(opened).toEqual([address]);
});

/** @vitest-environment happy-dom */
import { expect, it } from 'bun:test';

import { screen } from '@testing-library/react';
import { mentionInstances } from '@visor/shared/composer/mentions';
import type { FC } from 'react';

import { linkedView } from '~/web/orchestration/instances-data.fixture';
import { renderWebComponent } from '~/web/testing/render.fixture';

import { useMentionMenu } from './useMentionMenu';

const Menu: FC<{ folder?: string }> = ({ folder }) => {
  const { items, loading } = useMentionMenu({
    files: { ...(folder ? { folder } : {}), value: [], onChange: () => {} },
    sources: { instances: mentionInstances(linkedView), models: [] },
    content: '@tow',
    field: { current: null },
    onChange: () => {},
    typing: true,
  });

  return (
    <output>
      {items.length} listed{loading ? ', searching files' : ''}
    </output>
  );
};

it.each([
  ['with a folder', <Menu folder="/work/site" />, '1 listed, searching files'],
  ['without a folder', <Menu />, '1 listed'],
])('a chat %s searches files only where it has some', async (_name, menu, shown) => {
  await renderWebComponent(menu);
  expect(screen.getByRole('status').textContent).toBe(shown);
});

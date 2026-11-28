import { expect, test } from 'bun:test';

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { renderToStaticMarkup } from 'react-dom/server';

import { DASHBOARD_KEY } from '~/web/data/query-keys';

import { VimMappingSettings } from './VimMappingSettings';

const rendered = (vimMappings: object[]) => {
  const client = new QueryClient();

  client.setQueryData(DASHBOARD_KEY, { keybindings: { vimMappings } });

  const html = renderToStaticMarkup(
    <QueryClientProvider client={client}>
      <VimMappingSettings />
    </QueryClientProvider>,
  );

  client.clear();

  return html;
};

test('the current ones show, with a way to remove each', () => {
  const html = rendered([{ mode: 'insert', from: 'jk', to: '&lt;Esc&gt;' }]);

  expect(html).toContain('jk');
  expect(html).toContain('Remove jk');
});

test('one that no longer parses says so in place, and can still be removed', () => {
  const html = rendered([{ mode: 'normal', from: '<Nope>', to: 'x' }]);

  expect(html).toContain('isn’t a key Vim knows');
  expect(html).toContain('Remove &lt;Nope&gt;');
});

test('one on a leader key says which it takes over', () => {
  const html = rendered([{ mode: 'normal', from: '<Space>cr', to: 'x' }]);

  expect(html).toContain('Takes over');
  expect(html).toContain('Rename');
  expect(rendered([{ mode: 'insert', from: '<Space>cr', to: 'x' }])).not.toContain('Takes over');
  expect(rendered([{ mode: 'normal', from: '<Space>q', to: 'x' }])).not.toContain('Takes over');
});

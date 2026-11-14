import { expect, test } from 'bun:test';

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { renderToStaticMarkup } from 'react-dom/server';

import { OpenInEditor } from './OpenInEditor';

test('only the desktop app offers to open an editor', () => {
  const client = new QueryClient();

  try {
    expect(
      renderToStaticMarkup(
        <QueryClientProvider client={client}>
          <OpenInEditor folder="/fixture/project" />
        </QueryClientProvider>,
      ),
    ).toBe('');
  } finally {
    client.clear();
  }
});

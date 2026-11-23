import { expect, it } from 'bun:test';

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { renderToStaticMarkup } from 'react-dom/server';

import { Markdown } from '@/web/shared/markdown/Markdown';
import { MarkdownMore } from '@/web/shared/markdown/markdown-more';

import { commitMarkdown } from './commit-markdown';
import { commitRefQuery } from './commit-refs';

const found = (short: string) => ({
  state: 'found' as const,
  id: short.padEnd(40, '0'),
  short,
  subject: `Commit ${short}`,
});

// A conversation whose checkout has said what each id names already, so nothing is asked.
const rendered = (text: string) => {
  const client = new QueryClient();

  client.setQueryData(commitRefQuery('TEST-431', '81458c8').queryKey, found('81458c8'));
  client.setQueryData(commitRefQuery('TEST-431', '53e65e9').queryKey, found('53e65e9'));
  client.setQueryData(commitRefQuery('TEST-431', 'abcdef0').queryKey, { state: 'missing' });

  return renderToStaticMarkup(
    <QueryClientProvider client={client}>
      <MarkdownMore value={commitMarkdown('TEST-431')}>
        <Markdown text={text} />
      </MarkdownMore>
    </QueryClientProvider>,
  );
};

it('draws ids that name a commit as chips, plain or in backticks, and leaves the rest as text', () => {
  const html = rendered('Fixed in 81458c8 and `53e65e9`, not in abcdef0, 2026112 or deadbee.');

  expect(html).toContain('aria-label="Commit 81458c8, Commit 81458c8"');
  expect(html).toContain('aria-label="Commit 53e65e9, Commit 53e65e9"');
  expect(html.match(/git-commit-chip/g)).toHaveLength(2);
  expect(html).toContain('abcdef0');
});

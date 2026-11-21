import { expect, test } from 'bun:test';

import { type CodeHighlight, MAX_HIGHLIGHT_LENGTH } from '@visor/shared/code/highlight';

import { mountRoutes } from '@/lib/http/routes.fixture';

import { createHighlightRoutes, highlightCode } from './highlight';

// A small TypeScript file, as the phone sends a pull request's lines.
const SOURCE = "import { readCart } from './cart';\n\nexport const limit = 20;";

const post = (
  body: unknown,
  syntax: () => Promise<'one-dark-pro' | 'github-light'> = async () => 'one-dark-pro',
) =>
  mountRoutes('/api/code', createHighlightRoutes(syntax)).request('/api/code/highlight', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });

test("colors a file's lines by its path, in the owner's theme", async () => {
  const response = await post({ text: SOURCE, path: 'src/cart/saved.ts' });
  const highlight = (await response.json()) as CodeHighlight;

  expect(response.status).toBe(200);
  expect(highlight).toMatchObject({
    language: 'typescript',
    theme: 'one-dark-pro',
    background: '#282c34',
  });
  expect(highlight.lines).toHaveLength(3);
  expect(highlight.lines[1]).toEqual([]);
  expect(highlight.lines.map((line) => line.map(({ text }) => text).join(''))).toEqual(
    SOURCE.split('\n'),
  );
  // One Dark Pro's keyword purple, on `import` and `export`.
  expect(highlight.lines[0]?.[0]).toEqual({ text: 'import', color: '#C678DD' });
  expect(highlight.lines[2]?.[0]).toEqual({ text: 'export', color: '#C678DD' });
});

test('a named language and theme win, and anything unknown reads as plain text', async () => {
  const named = await highlightCode({
    text: 'SELECT 1;',
    path: 'notes.txt',
    language: 'sql',
    theme: 'github-light',
  });

  const plain = await highlightCode({
    text: 'just words',
    path: 'README.unknown',
    theme: 'github-light',
  });

  expect(named.language).toBe('sql');
  expect(named.lines[0]?.[0]?.text).toBe('SELECT');
  expect(plain.language).toBe('text');
  // Plain text has no color of its own; it takes the theme's foreground.
  expect(plain.lines).toEqual([[{ text: 'just words' }]]);
  expect(plain.foreground).toBe('#24292e');
});

test('refuses text past the limit and themes Visor has no grammar colors for', async () => {
  const long = await post({ text: 'a'.repeat(MAX_HIGHLIGHT_LENGTH + 1), path: 'a.ts' });
  const theme = await post({ text: SOURCE, path: 'a.ts', theme: 'neon' });

  expect(long.status).toBe(400);
  expect(theme.status).toBe(400);
  // The answer names the problem, not the text it was sent.
  expect(await long.text()).not.toContain('aaaa');
});

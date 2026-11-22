import { expect, test } from 'bun:test';

import { seedOf } from '@visor/editor/file-editor/file-syntax';
import type { CodeFile } from '@visor/shared/code/code';
import { type CodeHighlight, MAX_HIGHLIGHT_LENGTH } from '@visor/shared/code/highlight';

import { mountRoutes } from '@/lib/http/routes.fixture';

import {
  createHighlightRoutes,
  highlightCode,
  highlightTarget,
  withQuickColors,
} from './highlight';

// A small TypeScript file, as the phone sends a pull request's lines.
const SOURCE = "import { readCart } from './cart';\n\nexport const limit = 20;";

const onDisk: CodeFile = { path: 'src/cart.ts', size: SOURCE.length, text: SOURCE, revision: 'r1' };

const routes = () =>
  mountRoutes(
    '/api/code',
    createHighlightRoutes(async () => 'one-dark-pro'),
  );

const post = (body: unknown, headers: Record<string, string> = {}) =>
  routes().request('/api/code/highlight', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...headers },
    body: JSON.stringify(body),
  });

// The runs laid back over the text, their colors as the editor reads them.
const runsOver = (text: string, highlight: CodeHighlight) => {
  const { lines } = seedOf(highlight);

  return text.split('\n').map((line, at) => {
    let start = 0;

    return (lines[at] ?? []).map(([length, color]) => {
      const run = { text: line.slice(start, start + length), color };

      start += length;

      return run;
    });
  });
};

test("colors a file's lines by its path, in the owner's theme, as compact runs", async () => {
  const response = await post({ text: SOURCE, path: 'src/cart/saved.ts' });
  const highlight = (await response.json()) as CodeHighlight;
  const runs = runsOver(SOURCE, highlight);

  expect(response.status).toBe(200);
  expect(response.headers.get('Cache-Control')).toBe('private, no-cache');
  expect(highlight).toMatchObject({ language: 'typescript', theme: 'one-dark-pro' });
  expect(highlight.background).toMatch(/^#[\da-f]{6}$/i);
  expect(highlight.lines[1]).toEqual([]);
  expect(runs.map((line) => line.map(({ text }) => text).join(''))).toEqual(SOURCE.split('\n'));
  // The keywords share a color of their own.
  expect(runs[0]?.[0]?.text).toBe('import');
  expect(runs[2]?.[0]).toEqual({ text: 'export', color: runs[0]?.[0]?.color });
  expect(runs[0]?.[0]?.color).not.toBe(highlight.colors[0]);
});

test('answers 304 when the client already has the same text in the same theme', async () => {
  const first = await post({ text: SOURCE, path: 'a.ts' });
  const etag = first.headers.get('ETag') ?? '';
  const again = await post({ text: SOURCE, path: 'a.ts' }, { 'If-None-Match': etag });
  const changed = await post({ text: `${SOURCE}\n`, path: 'a.ts' }, { 'If-None-Match': etag });

  const relit = await post(
    { text: SOURCE, path: 'a.ts', theme: 'github-light' },
    { 'If-None-Match': etag },
  );

  expect(etag).toMatch(/^"[\w-]{43}"$/);
  expect(again.status).toBe(304);
  expect(await again.text()).toBe('');
  expect(changed.status).toBe(200);
  expect(relit.status).toBe(200);
});

test('a file comes with its colors in the theme it names, laid over its own text', async () => {
  // Opened before, so its colors are kept and it can't miss the wait.
  await highlightCode(highlightTarget({ text: SOURCE, path: onDisk.path, theme: 'one-dark-pro' }));

  const file = await withQuickColors(onDisk, 'one-dark-pro');
  const highlight = 'text' in file ? file.highlight : undefined;

  expect(highlight?.theme).toBe('one-dark-pro');
  expect(highlight && runsOver(SOURCE, highlight)[0]?.[0]?.text).toBe('import');
});

test('a file not colored before is colored for it when there is time', async () => {
  const fresh = { ...onDisk, text: `${SOURCE}\n// colored on the way` };
  const file = await withQuickColors(fresh, 'one-dark-pro', 5_000);

  expect('text' in file && file.highlight?.lines).toHaveLength(4);
});

test('a file comes without colors when none are asked for, it is large or they take too long', async () => {
  const long = { ...onDisk, text: `${SOURCE}\n`.repeat(2000) };
  const large = { ...onDisk, large: true as const };
  // Coloring always yields between slices, so text it hasn't seen can't be done before a zero wait.
  const slow = { ...onDisk, text: `${SOURCE}\n// not colored yet` };

  expect(await withQuickColors(onDisk, undefined)).toEqual(onDisk);
  expect(await withQuickColors(long, 'one-dark-pro')).toEqual(long);
  expect(await withQuickColors(large, 'one-dark-pro')).toEqual(large);
  expect(await withQuickColors(slow, 'nord', 0)).toEqual(slow);
});

test('a named language wins, and anything unknown is plain text in the foreground', async () => {
  const named = await highlightCode(
    highlightTarget({
      text: 'SELECT 1;',
      path: 'notes.txt',
      language: 'sql',
      theme: 'github-light',
    }),
  );

  const plain = await highlightCode(
    highlightTarget({
      text: 'just words',
      path: 'README.unknown',
      theme: 'github-light',
    }),
  );

  expect(named.language).toBe('sql');
  expect(plain.language).toBe('text');
  // One run, in the foreground, the palette's first color.
  expect(plain.colors).toHaveLength(1);
  expect(plain.lines).toEqual([[[10, 0]]]);
});

test('refuses text past the limit and themes Visor has no colors for', async () => {
  const long = await post({ text: 'a'.repeat(MAX_HIGHLIGHT_LENGTH + 1), path: 'a.ts' });
  const theme = await post({ text: SOURCE, path: 'a.ts', theme: 'neon' });

  expect(long.status).toBe(400);
  expect(theme.status).toBe(400);
  // The answer names the problem, not the text it was sent.
  expect(await long.text()).not.toContain('aaaa');
});

test('colors a large file in slices, so other work goes on meanwhile', async () => {
  // Loaded first, so only the coloring itself is left to wait on.
  await highlightCode(highlightTarget({ text: SOURCE, path: 'warm.ts', theme: 'dark-plus' }));

  let colored = false;

  const coloring = highlightCode(
    highlightTarget({ text: `${SOURCE}\n`.repeat(2500), path: 'big.ts', theme: 'dark-plus' }),
  ).then(() => (colored = true));

  await new Promise((resolve) => setTimeout(resolve, 0));

  expect(colored).toBe(false);
  await coloring;
});

test('a string that runs across slices stays a string', async () => {
  const text = `const page = \`\n${'still the template\n'.repeat(2000)}\`;`;

  const { lines, colors } = await highlightCode(
    highlightTarget({ text, path: 'page.ts', theme: 'one-dark-pro' }),
  );

  const colorOf = (line: number) => colors[lines[line]?.[0]?.[1] ?? 0];

  // Long past the first slice, it's still in the string's color, not the foreground.
  expect(colorOf(1)).not.toBe(colors[0]);
  expect(colorOf(1999)).toBe(colorOf(1));
});

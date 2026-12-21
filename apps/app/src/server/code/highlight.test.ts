import { expect, test } from 'bun:test';

import { seedOf } from '@visor/editor/file-editor/file-syntax';
import type { CodeFile } from '@visor/shared/code/code';
import { CodeHighlightSchema, MAX_HIGHLIGHT_LENGTH } from '@visor/shared/code/highlight';
import type { CodeHighlight } from '@visor/shared/code/highlight';
import { withoutTerminalEscapes } from '@visor/shared/terminal/terminal-escapes';
import escapeCases from '@visor/shared/terminal/terminal-escapes.fixtures.json';

import { mountRoutes } from '~/lib/http/routes.fixture';

import { createHighlightRoutes, withQuickColors } from './highlight';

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

const highlighted = async (body: unknown) =>
  CodeHighlightSchema.parse(await (await post(body)).json());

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
  const highlight = CodeHighlightSchema.parse(await response.json());
  const runs = runsOver(SOURCE, highlight);

  expect(response.status).toBe(200);
  expect(response.headers.get('Cache-Control')).toBe('private, no-cache');
  expect(highlight).toMatchObject({ language: 'typescript', theme: 'one-dark-pro' });
  expect(highlight.background).toMatch(/^#[\da-f]{6}$/i);
  expect(highlight.lines[1]).toEqual([]);
  expect(runs.map((line) => line.map(({ text }) => text).join(''))).toEqual(SOURCE.split('\n'));
  expect(runs[0]?.[0]?.text.trim()).toBe('import');
  expect(runs[2]?.[0]?.text.trim()).toBe('export');
  expect(runs[2]?.[0]?.color).toBe(runs[0]?.[0]?.color);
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
  await post({ text: SOURCE, path: onDisk.path, theme: 'one-dark-pro' });

  const file = await withQuickColors(onDisk, 'one-dark-pro');
  const highlight = 'text' in file ? file.highlight : undefined;

  expect(highlight?.theme).toBe('one-dark-pro');
  expect(highlight && runsOver(SOURCE, highlight)[0]?.[0]?.text.trim()).toBe('import');
});

test('a file not colored before is colored for it when there is time', async () => {
  const fresh = { ...onDisk, text: `${SOURCE}\n// colored on the way` };
  const file = await withQuickColors(fresh, 'one-dark-pro', 5000);

  expect('text' in file && file.highlight?.lines).toHaveLength(4);
});

test('a file comes without colors when none are asked for, it is large or they take too long', async () => {
  const long = { ...onDisk, text: `${SOURCE}\n`.repeat(4000) };
  const large = { ...onDisk, large: true as const };
  // oxlint-disable-next-line visor/comments -- Bun fires setTimeout(0) about 1 ms late
  // Bun runs a zero timeout a millisecond later, so the text needs several slices to outlast it.
  const slow = { ...onDisk, text: `${SOURCE}\n`.repeat(3000) };

  expect(await withQuickColors(onDisk, undefined)).toEqual(onDisk);
  expect(await withQuickColors(long, 'one-dark-pro')).toEqual(long);
  expect(await withQuickColors(large, 'one-dark-pro')).toEqual(large);
  expect(await withQuickColors(slow, 'nord', 0)).toEqual(slow);
});

test('a named language wins, and anything unknown is plain text in the foreground', async () => {
  const named = await highlighted({
    text: 'SELECT 1;',
    path: 'notes.txt',
    language: 'sql',
    theme: 'github-light',
  });

  const plain = await highlighted({
    text: 'just words',
    path: 'README.unknown',
    theme: 'github-light',
  });

  expect(named.language).toBe('sql');
  expect(plain.language).toBe('text');
  expect(plain.colors).toHaveLength(1);
  expect(plain.lines).toEqual([[[10, 0]]]);
});

test('refuses text past the limit and themes Visor has no colors for', async () => {
  const long = await post({ text: 'a'.repeat(MAX_HIGHLIGHT_LENGTH + 1), path: 'a.ts' });
  const theme = await post({ text: SOURCE, path: 'a.ts', theme: 'neon' });

  expect(long.status).toBe(400);
  expect(theme.status).toBe(400);
  expect(await long.text()).not.toContain('aaaa');
});

test('colors a large file in slices, so other work goes on meanwhile', async () => {
  await post({ text: SOURCE, path: 'warm.ts', theme: 'dark-plus' });

  const big = { ...onDisk, path: 'big.ts', text: `${SOURCE}\n`.repeat(2500) };

  // oxlint-disable-next-line visor/comments -- a zero timer runs only once pending microtasks are done
  // With the theme warm, only a timer getting a turn between slices outlasts a zero wait.
  expect(await withQuickColors(big, 'dark-plus', 0)).toEqual(big);
});

test('a string that runs across slices stays a string', async () => {
  const text = `const page = \`\n${'still the template\n'.repeat(2000)}\`;`;

  const { lines, colors } = await highlighted({ text, path: 'page.ts', theme: 'one-dark-pro' });

  const colorOf = (line: number) => colors[lines[line]?.[0]?.[1] ?? 0];

  expect(colorOf(1)).not.toBe(colors[0]);
  expect(colorOf(1999)).toBe(colorOf(1));
});

const ESC = String.fromCharCode(0x1b);

const sgr = (codes: string) => `${ESC}[${codes}m`;

const terminalRuns = ({ text = '', lines, colors }: CodeHighlight) =>
  text.split('\n').map((line, at) => {
    let start = 0;

    return (lines[at] ?? []).map(([length, color, style = 0, background]) => {
      const run = {
        text: line.slice(start, start + length),
        color: colors[color],
        style,
        background: background === undefined ? undefined : colors[background],
      };

      start += length;

      return run;
    });
  });

const runOf = (highlight: CodeHighlight, text: string) =>
  terminalRuns(highlight)
    .flat()
    .find((run) => run.text === text);

test("colors terminal output from the theme's ANSI palette and sends it back without escapes", async () => {
  const output = [
    `${sgr('31')}red${sgr('0')} plain ${sgr('1;32')}bold${sgr('0')} ${sgr('2')}dim${sgr('0')}`,
    `${sgr('38;5;208')}orange${sgr('0')} ${sgr('38;2;10;20;30')}true${sgr('0')} ${sgr('4')}under${sgr('0')}`,
    `${sgr('30;42')}badge${sgr('0')} ${sgr('7')}reversed${sgr('0')}`,
  ].join('\n');

  const dark = await highlighted({ text: output, language: 'ansi', theme: 'one-dark-pro' });
  const light = await highlighted({ text: output, language: 'ansi', theme: 'github-light' });
  const foreground = dark.colors[0];

  expect(dark.language).toBe('ansi');
  expect(dark.text).toBe(withoutTerminalEscapes(output));
  expect(dark.text).not.toContain(ESC);
  expect(runOf(dark, 'red')?.color).not.toBe(foreground);
  expect(runOf(dark, 'red')?.color).not.toBe(runOf(light, 'red')?.color);
  expect(runOf(dark, ' plain ')?.color).toBe(foreground);
  expect(runOf(dark, 'bold')?.style).toBe(2);
  expect(runOf(dark, 'under')?.style).toBe(4);
  expect(runOf(dark, 'dim')?.color).toBe(`${foreground}80`);
  expect(runOf(dark, 'orange')?.color).toBe('#ff8700');
  expect(runOf(dark, 'true')?.color).toBe('#0a141e');
  expect(runOf(dark, 'badge')?.background).toMatch(/^#[\da-f]{6}$/i);
  expect(runOf(dark, 'reversed')).toMatchObject({ color: dark.background, background: foreground });
});

test.each(escapeCases.cases)(
  'terminal text comes back as the clients strip it: $name',
  async ({ text, plain }) => {
    const highlight = await highlighted({ text, language: 'ansi', theme: 'nord' });
    const lines = plain.split('\n');

    expect(highlight.text).toBe(plain);
    expect(highlight.lines.map((line) => line.reduce((sum, [length]) => sum + length, 0))).toEqual(
      lines.map((line) => line.length),
    );
  },
);

test('a very long terminal line comes back whole and plain, and colors carry on after it', async () => {
  const long = `${sgr('32')}${'passed '.repeat(800)}`;
  const output = `${long}\nstill green${sgr('0')} done`;
  const highlight = await highlighted({ text: output, language: 'ansi', theme: 'one-dark-pro' });
  const [first, second] = terminalRuns(highlight);

  expect(highlight.text).toBe(`${'passed '.repeat(800)}\nstill green done`);
  expect(first).toEqual([
    { text: 'passed '.repeat(800), color: highlight.colors[0], style: 0, background: undefined },
  ]);
  expect(second?.[0]?.text).toBe('still green');
  expect(second?.[0]?.color).not.toBe(highlight.colors[0]);
});

test('only text named as terminal output is read for escapes', async () => {
  const output = `${sgr('31')}red${sgr('0')}`;
  const plain = await highlighted({ text: output, path: 'ansi', theme: 'nord' });

  expect(plain.language).toBe('text');
  expect(plain.text).toBeUndefined();
});

test('terminal colors carry across the slices a long output is colored in', async () => {
  const rows = Array.from({ length: 2400 }, (_, row) => `row ${row} passed`);
  const output = `${sgr('32')}${rows.join('\n')}${sgr('0')} done`;
  const highlight = await highlighted({ text: output, language: 'ansi', theme: 'one-dark-pro' });
  const runs = terminalRuns(highlight);
  const green = runs[0]?.[0]?.color;

  expect(output.length).toBeGreaterThan(32_000);
  expect(highlight.text).toBe(withoutTerminalEscapes(output));
  expect(highlight.lines).toHaveLength(rows.length);
  expect(green).not.toBe(highlight.colors[0]);
  expect(runs.at(-1)?.[0]).toMatchObject({ text: 'row 2399 passed', color: green });
  expect(runs.at(-1)?.[1]).toMatchObject({ text: ' done', color: highlight.colors[0] });
});

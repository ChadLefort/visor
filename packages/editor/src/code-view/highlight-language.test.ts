import { describe, expect, test } from 'bun:test';

import {
  disposeHighlighter,
  getSharedHighlighter,
  parsePatchFiles,
  renderDiffWithHighlighter,
} from '@pierre/diffs';
import { SYNTAX_THEMES } from '@visor/shared/appearance/themes';

import { withHighlightLanguage } from './highlight-language';
import { createStreamTokenizer, highlightHtml, highlightTokens } from './highlights';
import { HIGHLIGHT_LANGUAGES } from './languages';

const patch = (name: string) => `diff --git a/${name} b/${name}
--- a/${name}
+++ b/${name}
@@ -1,2 +1,2 @@
 unchanged <tag> & value
-old content λ
+new content λ
`;

const parseFile = (name: string) => {
  const file = parsePatchFiles(patch(name), { throwOnError: true })[0]?.files[0];

  if (!file) {
    throw new Error('Expected a parsed fixture diff.');
  }

  return file;
};

type TextTree = { value?: string; children?: readonly TextTree[] };

const textContent = (node: TextTree): string =>
  node.value ?? node.children?.map(textContent).join('') ?? '';

// oxlint-disable-next-line visor/comments -- @pierre/highlights keeps its language table out of its exports
// @pierre/highlights doesn't export its language table, so this reads the file beside its entry.
const supportedLanguages = async () => {
  const table: { default: object } = await import(
    new URL('./languages.js', import.meta.resolve('@pierre/highlights')).href
  );

  return Object.keys(table.default);
};

const checkBundledLanguages = async () => {
  const supported = await supportedLanguages();

  expect([...HIGHLIGHT_LANGUAGES].toSorted()).toEqual(supported.toSorted());

  for (const language of ['typescript', 'tsx', 'python', 'rust', 'swift', 'bash', 'cpp', 'ruby']) {
    const result = await highlightTokens('const value = 42', {
      lang: language,
      theme: 'dark-plus',
    });

    expect(
      result.tokens
        .flat()
        .map((token) => token.content)
        .join(''),
    ).toBe('const value = 42');
  }

  const tokens = (
    await highlightTokens('const value = 42', {
      lang: 'typescript',
      theme: 'dark-plus',
    })
  ).tokens.flat();

  expect(new Set(tokens.map((token) => token.color)).size).toBeGreaterThan(1);
};

const checkThemes = async () => {
  for (const [id] of SYNTAX_THEMES) {
    const { foreground } = await createStreamTokenizer({ lang: 'typescript', theme: id });
    const result = await highlightTokens('const value = 42;', { lang: 'typescript', theme: id });

    expect(foreground.toLowerCase()).toBe((result.fg ?? '').toLowerCase());
    expect(new Set(result.tokens.flat().map((token) => token.color)).size).toBeGreaterThan(1);
  }
};

const checkPlainTextFallback = async () => {
  const original = parseFile('example.unrecognized');
  const file = withHighlightLanguage(original);

  expect(file).toEqual({ ...original, lang: 'text' });

  const highlighter = await getSharedHighlighter({
    langs: [],
    themes: ['dark-plus'],
    preferredHighlighter: 'highlights',
  });

  try {
    const rendered = renderDiffWithHighlighter(file, highlighter, {
      theme: 'dark-plus',
      lineDiffType: 'word-alt',
      useTokenTransformer: false,
      maxLineDiffLength: 1000,
      tokenizeMaxLineLength: 1000,
    });

    const deletions = rendered.code.deletionLines.map(textContent).join('\n');
    const additions = rendered.code.additionLines.map(textContent).join('\n');

    expect(deletions).toContain('unchanged <tag> & value');
    expect(deletions).toContain('old content λ');
    expect(additions).toContain('unchanged <tag> & value');
    expect(additions).toContain('new content λ');
  } finally {
    await disposeHighlighter();
  }
};

describe('local diff highlighting', () => {
  test.each([
    ['example.ts', 'typescript'],
    ['example.tsx', 'tsx'],
    ['example.js', 'javascript'],
    ['README.md', 'markdown'],
    ['config.yml', 'yml'],
    ['script.sh', 'zsh'],
    ['Dockerfile', 'dockerfile'],
    ['example.rs', 'rust'],
    ['src/main.swift', 'swift'],
    ['index.php', 'php'],
    ['init.lua', 'lua'],
    ['lib/main.dart', 'dart'],
    ['build.zig', 'zig'],
    ['example.cpp', 'cpp'],
    ['example.rb', 'ruby'],
    ['src/main.cr', 'crystal'],
    ['unknown.unrecognized', 'text'],
  ])('%s uses %s', (name, language) => {
    expect<string | undefined>(withHighlightLanguage(parseFile(name)).lang).toBe(language);
  });

  test('unknown explicit languages and prototype names fall back safely', () => {
    const file = parseFile('example.ts');

    expect(withHighlightLanguage({ ...file, lang: 'notalang' }).lang).toBe('text');
    expect(withHighlightLanguage({ ...file, lang: 'constructor' }).lang).toBe('text');
    expect(withHighlightLanguage({ ...file, lang: 'text' }).lang).toBe('text');
  });

  test('the language list matches @pierre/highlights', checkBundledLanguages);

  test('every Visor syntax theme loads and resolves a foreground color', checkThemes);

  test('highlightHtml wraps lines for CSS line counters and escapes HTML', async () => {
    const html = await highlightHtml('const a = 1;\n<script>alert(1)</script>', {
      lang: 'typescript',
      theme: 'dark-plus',
    });

    expect(html.match(/class="line"/g)).toHaveLength(2);
    expect(html).toContain('&lt;');
    expect(html).not.toContain('<script>');
  });

  test(
    'plain-text fallback preserves hunks, both sides, Unicode, and escaped markup',
    checkPlainTextFallback,
  );
});

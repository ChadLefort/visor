import { describe, expect, test } from 'bun:test';

import {
  disposeHighlighter,
  EXTENSION_TO_FILE_FORMAT,
  getSharedHighlighter,
  parsePatchFiles,
  renderDiffWithHighlighter,
} from '@pierre/diffs';
import { isSupportedLanguage } from '@pierre/highlights';
import { SYNTAX_THEMES } from '@visor/shared/appearance/themes';

import { UNCOLORED_LANGUAGES, withHighlightLanguage } from './highlight-language';
import { createStreamTokenizer, highlightHtml, highlightTokens } from './highlights';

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

const checkBundledLanguages = async () => {
  const uncolored = Object.values(EXTENSION_TO_FILE_FORMAT).filter(
    (language) => !isSupportedLanguage(String(language)),
  );

  expect(new Set<unknown>(uncolored)).toEqual(new Set(UNCOLORED_LANGUAGES));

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

  test('only the listed file types go uncolored', checkBundledLanguages);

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

  test.each(['notalang', 'constructor'])('code named as %s is plain text', async (lang) => {
    const code = 'const a = 1;';

    expect(await highlightHtml(code, { lang, theme: 'dark-plus' })).toBe(
      await highlightHtml(code, { lang: 'text', theme: 'dark-plus' }),
    );
  });

  test(
    'plain-text fallback preserves hunks, both sides, Unicode, and escaped markup',
    checkPlainTextFallback,
  );
});

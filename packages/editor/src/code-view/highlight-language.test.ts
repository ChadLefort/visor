import { describe, expect, test } from 'bun:test';

import {
  disposeHighlighter,
  getSharedHighlighter,
  parsePatchFiles,
  renderDiffWithHighlighter,
} from '@pierre/diffs';

import {
  getHighlightLanguage,
  isBundledLanguage,
  withHighlightLanguage,
} from './highlight-language';
import { bundledLanguages, createHighlighter } from './shiki';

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

  if (!file) throw new Error('Expected a parsed fixture diff.');

  return file;
};

type TextTree = { value?: string; children?: readonly TextTree[] };

const textContent = (node: TextTree): string =>
  node.value ?? node.children?.map(textContent).join('') ?? '';

const checkBundledLanguages = async () => {
  const highlighter = await createHighlighter({
    langs: Object.keys(bundledLanguages),
    themes: ['dark-plus'],
  });

  try {
    expect(highlighter.getTheme('dark-plus').type).toBe('dark');

    for (const language of Object.keys(bundledLanguages).filter(isBundledLanguage)) {
      const result = highlighter.codeToTokens('const value = 42', {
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

    const tokens = highlighter
      .codeToTokens('const value = 42', {
        lang: 'typescript',
        theme: 'dark-plus',
      })
      .tokens.flat();

    expect(new Set(tokens.map((token) => token.color)).size).toBeGreaterThan(1);
  } finally {
    highlighter.dispose();
  }
};

const checkPlainTextFallback = async () => {
  const original = parseFile('example.cpp');
  const file = withHighlightLanguage(original);

  expect(file).toEqual({ ...original, lang: 'text' });
  expect(original.lang).not.toBe('text');

  const highlighter = await getSharedHighlighter({
    langs: [],
    themes: ['dark-plus'],
    preferredHighlighter: 'shiki-js',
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
    ['example.cpp', 'text'],
    ['example.el', 'text'],
    ['example.rb', 'text'],
    ['unknown.unrecognized', 'text'],
  ])('%s uses %s', (name, language) => {
    expect(getHighlightLanguage(parseFile(name))).toBe(language);
  });

  test('unknown explicit languages and prototype names fall back safely', () => {
    const file = parseFile('example.ts');

    expect(getHighlightLanguage({ ...file, lang: 'cpp' })).toBe('text');
    expect(getHighlightLanguage({ ...file, lang: 'constructor' })).toBe('text');
    expect(getHighlightLanguage({ ...file, lang: 'text' })).toBe('text');
  });

  test(
    'every bundled language and alias loads with the JavaScript engine and Dark Plus',
    checkBundledLanguages,
  );

  test(
    'plain-text fallback preserves hunks, both sides, Unicode, and escaped markup',
    checkPlainTextFallback,
  );
});

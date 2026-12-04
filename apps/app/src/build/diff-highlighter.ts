import type { Plugin } from 'vite';

const HIGHLIGHTER_CHOICE =
  /\/node_modules\/@pierre\/diffs\/dist\/(?:highlighter\/shared_highlighter|worker\/workerHandlers-[\w-]+)\.js$/;

const SHIKI_IMPORT = /await import\("\.\/(?:backends\/shiki|shiki-[\w-]+)\.js"\)/;

const THEME_RESOLVER =
  /\/node_modules\/@pierre\/diffs\/dist\/(?:highlighter\/themes\/themeResolver|worker\/stream-tokenizer-[\w-]+)\.js$/;

const LANGUAGE_RESOLVER_PATH =
  '/node_modules/@pierre/diffs/dist/highlighter/languages/resolveLanguage.js';

const LANGUAGE_RESOLVER =
  /\/node_modules\/@pierre\/diffs\/dist\/highlighter\/languages\/resolveLanguage\.js$/;

const NO_SHIKI = 'Promise.reject(new Error("Visor builds only the highlights highlighter."))';

const replaceOnce = (source: string, from: string | RegExp, to: string) => {
  if (source.split(from).length !== 2) {
    throw new Error('The Pierre highlighter changed; review the Highlights-only integration.');
  }

  return source.replace(from, to);
};

export const diffHighlightsHighlighter = (): Plugin => ({
  name: 'visor-diff-highlights-highlighter',
  enforce: 'pre',
  transform: {
    filter: { id: [HIGHLIGHTER_CHOICE, THEME_RESOLVER, LANGUAGE_RESOLVER] },
    handler(source, id) {
      if (HIGHLIGHTER_CHOICE.test(id)) {
        return { code: replaceOnce(source, SHIKI_IMPORT, `await ${NO_SHIKI}`), map: null };
      }

      if (THEME_RESOLVER.test(id)) {
        let code = replaceOnce(source, 'import("@pierre/theming/themes")', NO_SHIKI);

        code = replaceOnce(code, 'import("shiki/core")', NO_SHIKI);

        return { code, map: null };
      }

      if (id.endsWith(LANGUAGE_RESOLVER_PATH)) {
        return {
          code: replaceOnce(source, 'await import("shiki/langs")', `await ${NO_SHIKI}`),
          map: null,
        };
      }
    },
  },
});

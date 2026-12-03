import type { Plugin } from 'vite';

const HIGHLIGHTER_CHOICE =
  /\/node_modules\/@pierre\/diffs\/dist\/(?:highlighter\/shared_highlighter|worker\/worker)\.js$/;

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

const WORKER_CHUNK =
  /\/node_modules\/@pierre\/diffs\/dist\/worker\/(?:shiki|highlights|stream-tokenizer)-[\w-]+\.js(?:\?|$)/;

// The dev server names the worker `worker.js?worker_file`, so a chunk importing plain `worker.js`
// runs a second copy of it. That one listens for messages too, but it arrives after the first
// `initialize`, so it answers every request with an error about a theme it never got. A build has
// one name for both.
export const diffWorkerSingleCopy = (): Plugin => ({
  name: 'visor-diff-worker-single-copy',
  apply: 'serve',
  enforce: 'pre',
  transform: {
    filter: { id: WORKER_CHUNK },
    handler: (source) => ({
      code: source.replace('from "./worker.js"', 'from "./worker.js?worker_file&type=module"'),
      map: null,
    }),
  },
});

import type { Plugin } from 'vite';

const SHIKI_ENGINE =
  /\/node_modules\/@pierre\/diffs\/dist\/(?:highlighter\/backends\/shiki|worker\/shiki-[\w-]+)\.js$/;

const ENGINE_CHOICE =
  'name === "shiki-wasm" ? (await import("shiki/engine/oniguruma")).createOnigurumaEngine(import("shiki/wasm")) : (await import("shiki/engine/javascript")).createJavaScriptRegexEngine()';

const JAVASCRIPT_ENGINE = '(await import("shiki/engine/javascript")).createJavaScriptRegexEngine()';

const HIGHLIGHTER_CHOICE =
  /\/node_modules\/@pierre\/diffs\/dist\/(?:highlighter\/shared_highlighter|worker\/worker)\.js$/;

const HIGHLIGHTS_IMPORT = /await import\("\.\/(?:backends\/highlights|highlights-[\w-]+)\.js"\)/;

const NO_HIGHLIGHTS =
  'await Promise.reject(new Error("Visor builds only the shiki-js highlighter."))';

const replaceOnce = (source: string, from: string | RegExp, to: string) => {
  if (source.split(from).length !== 2) {
    throw new Error('The Pierre highlighter changed; review the JavaScript-only integration.');
  }

  return { code: source.replace(from, to), map: null };
};

// Pierre keeps dynamic imports of the WASM engine and of its own highlights backend in both
// renderers even when callers select shiki-js, so each would ship unused.
export const diffJavaScriptHighlighter = (): Plugin => ({
  name: 'visor-diff-javascript-highlighter',
  enforce: 'pre',
  transform: {
    filter: { id: [SHIKI_ENGINE, HIGHLIGHTER_CHOICE] },
    handler(source, id) {
      if (SHIKI_ENGINE.test(id)) return replaceOnce(source, ENGINE_CHOICE, JAVASCRIPT_ENGINE);

      if (HIGHLIGHTER_CHOICE.test(id)) return replaceOnce(source, HIGHLIGHTS_IMPORT, NO_HIGHLIGHTS);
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

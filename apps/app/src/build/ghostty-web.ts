import type { Plugin } from 'vite';

import { replaceOnce } from './replace-once';

const GHOSTTY = /\/node_modules\/ghostty-web\/dist\/ghostty-web\.js(?:\?.*)?$/;
const INLINE_WASM = /data:application\/wasm;base64,[A-Za-z0-9+/=]+/g;

const INK_METRICS =
  'C = g.actualBoundingBoxAscent || this.fontSize * 0.8, I = g.actualBoundingBoxDescent || this.fontSize * 0.2, D = Math.ceil(C + I) + 2, i = Math.ceil(C) + 1;';

const LINE_METRICS =
  'C = g.fontBoundingBoxAscent || this.fontSize * 0.8, I = g.fontBoundingBoxDescent || this.fontSize * 0.2, D = Math.ceil(C + I), i = Math.ceil(C);';

const CHANGED = 'ghostty-web changed; review the build patches in ghostty-web.ts.';

// Two fixes to ghostty-web's bundle:
// - It inlines its WebAssembly as a data: URL the CSP refuses; the terminal loads the packaged
//   .wasm file instead, so the inline copy is dead weight.
// - It sizes rows from the ink of "M", shorter than the font's line, so Nerd Font powerline
//   glyphs (drawn to the full line) overhang their row's background. Rows use the line instead.
export const ghosttyWebFixes = (): Plugin => ({
  name: 'visor-ghostty-web-fixes',
  enforce: 'pre',
  transform: {
    filter: { id: GHOSTTY },
    handler(source, id) {
      if (!GHOSTTY.test(id)) return;

      const external = replaceOnce(source, INLINE_WASM, 'data:application/wasm;base64,', CHANGED);

      return { code: replaceOnce(external, INK_METRICS, LINE_METRICS, CHANGED), map: null };
    },
  },
});

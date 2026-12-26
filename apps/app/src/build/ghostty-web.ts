import type { Plugin } from 'vite';

import { replaceOnce } from './replace-once';

const GHOSTTY = /\/node_modules\/ghostty-web\/dist\/ghostty-web\.js(?:\?.*)?$/;
const INLINE_WASM = /data:application\/wasm;base64,[A-Za-z0-9+/=]+/g;

// oxlint-disable-next-line visor/comments -- what ghostty-web's bundle does by itself
// ghostty-web inlines its WebAssembly as a data: URL the CSP refuses. The terminal loads the packaged
// .wasm file instead, so the inline copy is dead weight.
export const ghosttyWebWithoutInlineWasm = (): Plugin => ({
  name: 'visor-ghostty-web-without-inline-wasm',
  enforce: 'pre',
  transform: {
    filter: { id: GHOSTTY },
    handler(source, id) {
      if (!GHOSTTY.test(id)) return;

      const code = replaceOnce(
        source,
        INLINE_WASM,
        'data:application/wasm;base64,',
        'ghostty-web changed; review its inline WebAssembly in ghostty-web.ts.',
      );

      return { code, map: null };
    },
  },
});

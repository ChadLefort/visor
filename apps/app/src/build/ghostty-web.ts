import type { Plugin } from 'vite';

import { replaceOnce } from './replace-once';

const GHOSTTY = /\/node_modules\/ghostty-web\/dist\/ghostty-web\.js(?:\?.*)?$/;
const INLINE_WASM = /data:application\/wasm;base64,[A-Za-z0-9+/=]+/g;

const INK_METRICS =
  'C = g.actualBoundingBoxAscent || this.fontSize * 0.8, I = g.actualBoundingBoxDescent || this.fontSize * 0.2, D = Math.ceil(C + I) + 2, i = Math.ceil(C) + 1;';

const LINE_METRICS =
  'C = g.fontBoundingBoxAscent || this.fontSize * 0.8, I = g.fontBoundingBoxDescent || this.fontSize * 0.2, D = Math.ceil(C + I), i = Math.ceil(C);';

const RENDER_LOOP = `      if (!this.isDisposed && this.isOpen) {
        this.renderer.render(this.wasmTerm, !1, this.viewportY, this, this.scrollbarOpacity);
        const B = this.wasmTerm.getCursor();
        B.y !== this.lastCursorY && (this.lastCursorY = B.y, this.cursorMoveEmitter.fire()), this.animationFrameId = requestAnimationFrame(A);
      }
    };
    A();`;

const RENDER_ON_CHANGE = `      this.animationFrameId = void 0;
      if (!this.isDisposed && this.isOpen) {
        this.renderer.render(this.wasmTerm, !1, this.viewportY, this, this.scrollbarOpacity);
        const B = this.wasmTerm.getCursor();
        B.y !== this.lastCursorY && (this.lastCursorY = B.y, this.cursorMoveEmitter.fire());
      }
    };
    this.requestRender = () => {
      !this.isDisposed && this.isOpen && this.animationFrameId === void 0 && (this.animationFrameId = requestAnimationFrame(A));
    }, this.renderer.requestRender = this.requestRender, this.scrollEmitter.event(this.requestRender), A();`;

const REQUESTS = [
  [RENDER_LOOP, RENDER_ON_CHANGE],
  [
    'this.wasmTerm.write(A), this.processTerminalResponses(),',
    'this.requestRender?.(), this.wasmTerm.write(A), this.processTerminalResponses(),',
  ],
  [
    '  requestRender() {\n  }\n',
    '  requestRender() {\n    this.terminal.requestRender?.();\n  }\n',
  ],
  ['this.hoveredHyperlinkId = A;', 'this.hoveredHyperlinkId = A, this.requestRender?.();'],
  ['this.hoveredLinkRange = A;', 'this.hoveredLinkRange = A, this.requestRender?.();'],
  [
    'this.cursorVisible = !this.cursorVisible;',
    'this.cursorVisible = !this.cursorVisible, this.requestRender?.();',
  ],
  [
    'if (s || this.cursorBlink) {',
    `const lit = g === 0 && I.visible && this.cursorVisible, turned = lit !== this.cursorLit;
    this.cursorLit = lit;
    if (s || turned) {`,
  ],
] as const;

const CHANGED = 'ghostty-web changed; review the build patches in ghostty-web.ts.';

// oxlint-disable-next-line visor/comments -- what ghostty-web's bundle does by itself
// Three fixes to ghostty-web's bundle:
// - It inlines its WebAssembly as a data: URL the CSP refuses; the terminal loads the packaged
//   .wasm file instead, so the inline copy is dead weight.
// - It sizes rows from the ink of "M", shorter than the font's line, so Nerd Font powerline
//   glyphs (drawn to the full line) overhang their row's background. Rows use the line instead.
// - It draws on every display frame, and the cursor's row each time. It draws after output, a
//   scroll, a selection, a hover or a blink instead.
export const patchGhosttyWeb = (source: string) =>
  [
    [INLINE_WASM, 'data:application/wasm;base64,'] as const,
    [INK_METRICS, LINE_METRICS] as const,
    ...REQUESTS,
  ].reduce(
    (patched, [find, replacement]) => replaceOnce(patched, find, replacement, CHANGED),
    source,
  );

export const ghosttyWebFixes = (): Plugin => ({
  name: 'visor-ghostty-web-fixes',
  enforce: 'pre',
  transform: {
    filter: { id: GHOSTTY },
    handler(source, id) {
      if (!GHOSTTY.test(id)) return;

      return { code: patchGhosttyWeb(source), map: null };
    },
  },
});

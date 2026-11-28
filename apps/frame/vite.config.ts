import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';

import { FRAME_PAGE_PATH } from '@visor/shared/frame';
import react from '@vitejs/plugin-react';
import { defineConfig, type Plugin } from 'vite';

import { scaleCss } from './build/scale.ts';
import { frameTokensCss } from './build/tokens.ts';

const TOKENS = 'virtual:frame-tokens.css';
const FONTS = resolve(import.meta.dirname, '../../packages/ui/src/assets/fonts');

/** One Dark's tokens as `:root` custom properties, made from the design system at build time. */
const tokens = (): Plugin => ({
  name: 'visor-frame-tokens',
  resolveId: (id) => (id === TOKENS ? `\0${TOKENS}` : undefined),
  load: (id) => (id === `\0${TOKENS}` ? frameTokensCss() : undefined),
});

const SOURCE = resolve(import.meta.dirname, 'src');

/**
 * The frame's stylesheets with their lengths following the owner's scale. The voice screens keep
 * theirs: their pupil steps are whole pixels of the mascot's grid.
 */
const scale = (): Plugin => ({
  name: 'visor-frame-scale',
  enforce: 'pre',
  transform: (code, id) =>
    id.startsWith(SOURCE) && id.endsWith('.css') && !id.endsWith('/voice.css')
      ? { code: scaleCss(code), map: null }
      : undefined,
});

/** The fonts' licenses go with the fonts. */
const licenses = (): Plugin => ({
  name: 'visor-frame-licenses',
  async generateBundle() {
    for (const name of ['Roboto-OFL.txt', 'JetBrainsMono-OFL.txt'])
      this.emitFile({
        type: 'asset',
        fileName: name,
        source: await readFile(resolve(FONTS, name), 'utf8'),
      });
  },
});

/**
 * The frame's page, served by Visor at `/frame/`. It runs in Android System WebView 106 on a slow
 * photo frame, so scripts target Chrome 106 and styles Chrome 61, which keeps the minifier from
 * writing four and eight-digit hex colors the frame rejects.
 */
export default defineConfig({
  base: FRAME_PAGE_PATH,
  envDir: false,
  publicDir: false,
  plugins: [
    react({ compiler: { target: '19', reportDiagnostics: true } }),
    tokens(),
    scale(),
    licenses(),
  ],
  // Always React's production build, whatever NODE_ENV the shell or a test runner set.
  define: { 'process.env.NODE_ENV': JSON.stringify('production') },
  build: {
    target: 'chrome106',
    cssTarget: 'chrome61',
    outDir: 'dist',
    emptyOutDir: true,
    // Fonts stay files the WebView caches, rather than base64 in the stylesheet.
    assetsInlineLimit: 0,
    modulePreload: { polyfill: false },
    rolldownOptions: {
      // A component the React Compiler can't compile loses its memoization, so that fails the build.
      onLog(level, log, handler) {
        if (log.plugin === 'vite:react-compiler') throw new Error(`React Compiler: ${log.message}`);

        handler(level, log);
      },
    },
  },
});

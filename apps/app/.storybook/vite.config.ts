import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

import { cssOptions } from '../src/build/css.ts';

export default defineConfig({
  envDir: false,
  plugins: [react({ compiler: { target: '19', reportDiagnostics: true } })],
  resolve: { tsconfigPaths: true },
  css: cssOptions,
  build: {
    rolldownOptions: {
      onLog(level, log, handler) {
        if (log.plugin === 'vite:react-compiler') {
          throw new Error(`React Compiler: ${log.message}`);
        }

        handler(level, log);
      },
    },
  },
});

import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig({
  envDir: false,
  plugins: [react({ compiler: { target: '19', reportDiagnostics: true } }), tailwindcss()],
  resolve: { tsconfigPaths: true },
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

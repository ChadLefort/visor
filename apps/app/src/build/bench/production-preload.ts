import { join } from 'node:path';

// oxlint-disable-next-line visor/comments -- the swap happens in Bun's resolver, out of the demo's sight
// Preloaded into `src/dev-demo.ts` by the bench, the end-to-end run and the iPhone UI tests, so the demo serves the
// production build in place of Vite's dev server without the demo knowing. Nothing else resolves
// through this.
const production = join(import.meta.dir, 'production-vite.ts');

Bun.plugin({
  name: 'bench-production-demo',
  setup(build) {
    build.onResolve({ filter: /^\.\.\/vite\.config$/ }, ({ importer }) =>
      importer.endsWith('/src/dev-demo.ts') ? { path: production } : undefined,
    );
    // Bun on Linux never hands bare package imports to onResolve, so Vite is swapped where it
    // loads instead. Only the demo imports it in this process.
    build.onLoad({ filter: /\/node_modules\/vite\/dist\/node\/index\.js$/ }, () => ({
      contents: `export * from ${JSON.stringify(production)};`,
      loader: 'js',
    }));
  },
});

// The bench asks for the demo's memory with SIGUSR2. A full collection first makes the number
// follow what the demo keeps rather than when its collector last ran.
process.on('SIGUSR2', () => {
  Bun.gc(true);
  console.log(`bench memory: ${process.memoryUsage().rss}`);
});

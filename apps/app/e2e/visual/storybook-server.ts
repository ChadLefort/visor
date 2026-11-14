import { resolve, sep } from 'node:path';

// Serves the built Storybook on loopback for the visual suite, on a port the system picks, and
// prints where: `bun e2e/visual/storybook-server.ts`.
const root = resolve('storybook-static');

if (!(await Bun.file(resolve(root, 'index.json')).exists())) {
  console.error('storybook-static/index.json is missing; run `bun run storybook:build` first.');
  process.exit(1);
}

const server = Bun.serve({
  hostname: '127.0.0.1',
  port: 0,
  async fetch(request) {
    const path = resolve(root, `.${decodeURIComponent(new URL(request.url).pathname)}`);
    const file = Bun.file(path.endsWith(sep) ? `${path}index.html` : path);

    if (!path.startsWith(`${root}${sep}`) || !(await file.exists()))
      return new Response(null, { status: 404 });

    return new Response(file);
  },
});

for (const signal of ['SIGINT', 'SIGTERM'] as const)
  process.on(signal, () => void server.stop(true).finally(() => process.exit(0)));

console.log(`Storybook: ${server.url}`);

import { serveStorybook } from '@visor/app/src/build/storybook-static';

const server = serveStorybook();

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.on(signal, () => void server.stop(true).finally(() => process.exit(0)));
}

console.log(`Storybook: ${server.url}`);

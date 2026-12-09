import { existsSync, readFileSync } from 'node:fs';
import { join, resolve, sep } from 'node:path';

import * as z from 'zod/mini';

const ROOT = join(import.meta.dirname, '../../storybook-static');

const INDEX = join(ROOT, 'index.json');

const IndexSchema = z.object({
  entries: z.record(z.string(), z.object({ id: z.string(), type: z.string() })),
});

export const storyIds = () =>
  Object.values(IndexSchema.parse(JSON.parse(readFileSync(INDEX, 'utf8'))).entries)
    .filter(({ type }) => type === 'story')
    .map(({ id }) => id);

export const serveStorybook = () => {
  if (!existsSync(INDEX)) {
    throw new Error('storybook-static/index.json is missing; run `bun run storybook:build` first.');
  }

  return Bun.serve({
    hostname: '127.0.0.1',
    port: 0,
    async fetch(request) {
      const path = resolve(ROOT, `.${decodeURIComponent(new URL(request.url).pathname)}`);
      const file = Bun.file(path);

      if (!path.startsWith(`${ROOT}${sep}`) || !(await file.exists())) {
        return new Response(null, { status: 404 });
      }

      return new Response(file);
    },
  });
};

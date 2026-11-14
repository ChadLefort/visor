import { join } from 'node:path';

import type { APIRoute } from 'astro';

import { llmsIndex } from '../agents/llms';

// Built once, from the repository's README at build time.
export const GET: APIRoute = async () =>
  new Response(llmsIndex(await Bun.file(join(process.cwd(), '../../README.md')).text()), {
    headers: { 'content-type': 'text/plain; charset=utf-8' },
  });

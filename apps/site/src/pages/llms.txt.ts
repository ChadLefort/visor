import { join } from 'node:path';

import type { APIRoute } from 'astro';

import { llmsIndex } from '../agents/llms';

export const GET: APIRoute = async () =>
  new Response(llmsIndex(await Bun.file(join(process.cwd(), '../../README.md')).text()), {
    headers: { 'content-type': 'text/plain; charset=utf-8' },
  });

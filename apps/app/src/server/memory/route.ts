import {
  MemoryChangeSchema,
  MemoryEntryChangeSchema,
  MemoryKeepSchema,
  MemoryReviewInputSchema,
  MemorySwitchSchema,
} from '@visor/shared/agents/memory';
import { Hono } from 'hono';

import { jsonBody } from '~/lib/http/middleware.server';
import type { ApiEnv } from '~/lib/http/middleware.server';

import type { createMemoryActions } from './actions';

export const createMemoryRoutes = (memory: ReturnType<typeof createMemoryActions>) =>
  new Hono<ApiEnv>()
    .get('/memory', async (c) => c.json(await memory.read()))
    .post(
      '/memory',
      jsonBody(MemoryChangeSchema, { message: 'Provide SOUL.md, MEMORY.md or USER.md.' }),
      async (c) => c.json(await memory.save(c.req.valid('json'))),
    )
    .get('/memory/overview', async (c) => c.json(await memory.overview()))
    .post(
      '/memory/switch',
      jsonBody(MemorySwitchSchema, { message: 'Say whether memory is on, and which one.' }),
      async (c) => c.json(await memory.switch(c.req.valid('json'))),
    )
    .post(
      '/memory/entry',
      jsonBody(MemoryEntryChangeSchema, {
        message: 'Provide the memory, and the entry or its new text.',
      }),
      async (c) => c.json(await memory.changeEntry(c.req.valid('json'))),
    )
    .post(
      '/memory/keep',
      jsonBody(MemoryKeepSchema, { message: 'Provide the memory and the entry to keep.' }),
      async (c) => c.json(await memory.keep(c.req.valid('json'))),
    )
    .post(
      '/memory/review',
      jsonBody(MemoryReviewInputSchema, {
        message: 'Provide the review settings: whether it’s on, its time and its days.',
      }),
      async (c) => c.json(await memory.saveReview(c.req.valid('json'))),
    )
    .post('/memory/review/run', async (c) => c.json(await memory.review()));

export type MemoryApp = ReturnType<typeof createMemoryRoutes>;

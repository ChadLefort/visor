import {
  MemoryEntryChangeSchema,
  MemoryKeepSchema,
  MemoryReviewInputSchema,
  MemorySwitchSchema,
} from '@visor/shared/agents/memory';
import { parseRequest } from '@visor/shared/responses';
import { Hono } from 'hono';

import { parsedBody } from '~/lib/http/middleware.server';
import type { ApiEnv } from '~/lib/http/middleware.server';

import type { createMemoryActions } from './actions';
import { parseMemoryChange } from './files';

const parseSwitch = (input: unknown) =>
  parseRequest(MemorySwitchSchema, input, 'Say whether memory is on, and which one.');

const parseEntry = (input: unknown) =>
  parseRequest(
    MemoryEntryChangeSchema,
    input,
    'Provide the memory, and the entry or its new text.',
  );

const parseKeep = (input: unknown) =>
  parseRequest(MemoryKeepSchema, input, 'Provide the memory and the entry to keep.');

const parseReview = (input: unknown) =>
  parseRequest(
    MemoryReviewInputSchema,
    input,
    'Provide the review settings: whether it’s on, its time and its days.',
  );

export const createMemoryRoutes = (memory: ReturnType<typeof createMemoryActions>) =>
  new Hono<ApiEnv>()
    .get('/memory', async (c) => c.json(await memory.read()))
    .post('/memory', parsedBody(parseMemoryChange), async (c) =>
      c.json(await memory.save(c.req.valid('json'))),
    )
    .get('/memory/overview', async (c) => c.json(await memory.overview()))
    .post('/memory/switch', parsedBody(parseSwitch), async (c) =>
      c.json(await memory.switch(c.req.valid('json'))),
    )
    .post('/memory/entry', parsedBody(parseEntry), async (c) =>
      c.json(await memory.changeEntry(c.req.valid('json'))),
    )
    .post('/memory/keep', parsedBody(parseKeep), async (c) =>
      c.json(await memory.keep(c.req.valid('json'))),
    )
    .post('/memory/review', parsedBody(parseReview), async (c) =>
      c.json(await memory.saveReview(c.req.valid('json'))),
    )
    .post('/memory/review/run', async (c) => c.json(await memory.review()));

export type MemoryApp = ReturnType<typeof createMemoryRoutes>;

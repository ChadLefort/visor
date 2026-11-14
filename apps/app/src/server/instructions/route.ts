import { Hono } from 'hono';

import { type ApiEnv, parsedBody } from '@/lib/http/middleware.server';

import { type Instructions, parseInstructionsChange } from './instructions';

// Room for the longest instructions, escaped as JSON.
const BODY_LIMIT = 512 * 1024;

export const createInstructionsRoutes = (instructions: Instructions) =>
  new Hono<ApiEnv>()
    .get('/instructions', async (c) => c.json(await instructions.readAll()))
    .post('/instructions', parsedBody(parseInstructionsChange, BODY_LIMIT), async (c) => {
      const { name, text } = c.req.valid('json');

      return c.json(await instructions.save(name, text));
    });

export type InstructionsApp = ReturnType<typeof createInstructionsRoutes>;

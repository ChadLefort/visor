import { Hono } from 'hono';

import { parsedBody } from '~/lib/http/middleware.server';
import type { ApiEnv } from '~/lib/http/middleware.server';
import type { FeatureContext } from '~/server/runtime/feature-context';

import { parseKeybindingsInput, parseVimInput, saveKeybindings, saveVim } from './keybindings';

export const createKeybindingRoutes = (store: FeatureContext) =>
  new Hono<ApiEnv>()
    .post('/keybindings', parsedBody(parseKeybindingsInput), async (c) =>
      c.json(await saveKeybindings(store, c.req.valid('json'))),
    )
    .post('/vim', parsedBody(parseVimInput), async (c) =>
      c.json({ enabled: await saveVim(store, c.req.valid('json')) }),
    );

export type KeybindingsApp = ReturnType<typeof createKeybindingRoutes>;

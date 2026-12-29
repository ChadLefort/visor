import { VimInputSchema } from '@visor/shared/navigation/keybindings';
import { Hono } from 'hono';

import { jsonBody, parsedBody } from '~/lib/http/middleware.server';
import type { ApiEnv } from '~/lib/http/middleware.server';
import type { FeatureContext } from '~/server/runtime/feature-context';

import { parseKeybindingsInput, saveKeybindings, saveVim } from './keybindings';

export const createKeybindingRoutes = (store: FeatureContext) =>
  new Hono<ApiEnv>()
    .post('/keybindings', parsedBody(parseKeybindingsInput), async (c) =>
      c.json(await saveKeybindings(store, c.req.valid('json'))),
    )
    .post('/vim', jsonBody(VimInputSchema, { message: 'Say whether Vim mode is on.' }), async (c) =>
      c.json({ enabled: await saveVim(store, c.req.valid('json')) }),
    );

export type KeybindingsApp = ReturnType<typeof createKeybindingRoutes>;

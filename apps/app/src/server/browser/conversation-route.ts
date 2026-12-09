import {
  BROWSER_FRAME_BODY_BYTES,
  BrowserFrameInputSchema,
  BrowserPickInputSchema,
  BrowserTabInputSchema,
  OpenBrowserInputSchema,
} from '@visor/shared/chats/conversation';
import { Hono } from 'hono';

import { jsonBody } from '~/lib/http/middleware.server';
import type { ApiEnv } from '~/lib/http/middleware.server';
import type { createBrowserActions } from '~/server/browser/actions';
import { TICKET } from '~/server/conversations/paths';

const ok = { ok: true } as const;

type ConversationBrowser = Pick<
  ReturnType<typeof createBrowserActions>,
  'openBrowser' | 'stopBrowser' | 'browserTab' | 'frameMessage' | 'pickInBrowser'
>;

export const createConversationBrowserRoutes = (app: ConversationBrowser) =>
  new Hono<ApiEnv>()
    .post(
      `${TICKET}/open-browser`,
      jsonBody(OpenBrowserInputSchema, { message: 'Enter an http or https URL.' }),
      async (c) => {
        await app.openBrowser(c.req.param('key'), c.req.valid('json').url);

        return c.json(ok);
      },
    )
    .post(`${TICKET}/stop-browser`, async (c) => {
      await app.stopBrowser(c.req.param('key'));

      return c.json(ok);
    })
    .post(
      `${TICKET}/browser-tab`,
      jsonBody(BrowserTabInputSchema, { message: 'Say which tab, and add, select or close.' }),
      async (c) => {
        await app.browserTab(c.req.param('key'), c.req.valid('json'), c.req.raw.signal);

        return c.json(ok);
      },
    )
    .post(
      `${TICKET}/browser-frame`,
      jsonBody(BrowserFrameInputSchema, { limit: BROWSER_FRAME_BODY_BYTES }),
      async (c) => {
        const reply = await app.frameMessage(
          c.req.param('key'),
          c.req.valid('json'),
          c.req.raw.signal,
        );

        return c.json({ reply: reply ?? null });
      },
    )
    .post(`${TICKET}/browser-pick`, jsonBody(BrowserPickInputSchema), async (c) => {
      const { mode, tab } = c.req.valid('json');
      const pick = await app.pickInBrowser(c.req.param('key'), mode, c.req.raw.signal, tab);

      return c.json({ pick: pick ?? null });
    });

import {
  LINK_ACCEPT_PATH,
  LINK_BACKEND_PATH,
  LINK_CHAT_PATH,
  LINK_CHATS_PATH,
  LINK_CLAIM_PATH,
  LINK_FRAME_CHAT_PATH,
  LINK_NOW_PATH,
  LINK_RECORDS_PATH,
  LINK_REPORT_PATH,
  LINK_REPOSITORY_PATH,
  LINK_RUN_BUNDLE_PATH,
  LINK_RUN_PATH,
  LINK_SYNC_PATH,
  LINK_TODO_PATH,
} from '@visor/shared/link';
import { Hono } from 'hono';

import type { PublicEnv } from '@/lib/http/middleware.server';
import { readBody } from '@/lib/http/response.server';
import { linked, UNKNOWN_INSTANCE } from '@/server/link/middleware';
import { RECORDS_BODY_BYTES } from '@/server/link/records';
import { LINK_BODY_BYTES } from '@/server/link/trade';
import type { Application } from '@/server/runtime/application.ts';

export const createLinkedServerRoutes = (
  app: Pick<Application, 'link' | 'linkedChats' | 'peerRuns' | 'todos'>,
) =>
  new Hono<PublicEnv>()
    .post(LINK_ACCEPT_PATH, async (c) => {
      const group = await app.link.accept(await readBody(c.req.raw));

      return group ? c.json(group) : c.json({ error: 'That invite is used up or expired.' }, 403);
    })
    .post(LINK_SYNC_PATH, linked(app.link), async (c) => {
      const traded = await app.link.receive(
        c.req.raw.headers,
        await readBody(c.req.raw, LINK_BODY_BYTES),
      );

      return traded ? c.json(traded) : c.json(UNKNOWN_INSTANCE, 401);
    })
    .post(LINK_RECORDS_PATH, linked(app.link), async (c) => {
      const records = await app.link.records(
        c.req.raw.headers,
        await readBody(c.req.raw, RECORDS_BODY_BYTES),
      );

      return records ? c.json(records) : c.json(UNKNOWN_INSTANCE, 401);
    })
    .post(LINK_NOW_PATH, async (c) => {
      const now = await app.link.nowFor(c.req.raw.headers);

      return now ? c.json(now) : c.json(UNKNOWN_INSTANCE, 401);
    })
    .post(LINK_BACKEND_PATH, linked(app.link), async (c) => {
      const backend = app.link.backendFor(c.req.raw.headers, await readBody(c.req.raw));

      return backend ? c.json(backend) : c.json(UNKNOWN_INSTANCE, 401);
    })
    .post(LINK_CLAIM_PATH, (c) => {
      const claim = app.link.claim(c.req.raw.headers);

      return claim ? c.json(claim) : c.json(UNKNOWN_INSTANCE, 401);
    })
    // Another linked instance's agent hands work here as a chat, or carries one on, asks how they
    // are, and hears back how each went.
    .post(LINK_CHAT_PATH, linked(app.link), async (c) => {
      const chat = await app.linkedChats.chatFor(c.req.raw.headers, await readBody(c.req.raw));

      return chat ? c.json(chat) : c.json(UNKNOWN_INSTANCE, 401);
    })
    .post(LINK_CHATS_PATH, linked(app.link), async (c) => {
      const chats = await app.linkedChats.chatsFor(c.req.raw.headers, await readBody(c.req.raw));

      return chats ? c.json(chats) : c.json(UNKNOWN_INSTANCE, 401);
    })
    // Another linked instance's wall frame reads a chat here, as this one's frame would show it.
    .post(LINK_FRAME_CHAT_PATH, linked(app.link), async (c) => {
      const answer = await app.link.frameChatFor(c.req.raw.headers, await readBody(c.req.raw));

      if (!answer) return c.json(UNKNOWN_INSTANCE, 401);

      return answer.chat ? c.json(answer.chat) : c.json({ error: 'That chat isn’t shown.' }, 404);
    })
    .post(LINK_REPORT_PATH, linked(app.link), async (c) => {
      const reported = await app.linkedChats.reportFor(
        c.req.raw.headers,
        await readBody(c.req.raw),
      );

      return reported ? c.json(reported) : c.json(UNKNOWN_INSTANCE, 401);
    })
    // Another linked instance runs a part of its split here, looks at it, tells it something,
    // stops it, and takes its branch home.
    .post(LINK_RUN_PATH, linked(app.link), async (c) => {
      const answer = await app.peerRuns.runFor(c.req.raw.headers, await readBody(c.req.raw));

      return answer ? c.json(answer) : c.json(UNKNOWN_INSTANCE, 401);
    })
    .post(LINK_RUN_BUNDLE_PATH, linked(app.link), async (c) => {
      const bundle = await app.peerRuns.bundleFor(c.req.raw.headers, await readBody(c.req.raw));

      return bundle ?? c.json(UNKNOWN_INSTANCE, 401);
    })
    .post(LINK_REPOSITORY_PATH, linked(app.link), async (c) => {
      const answer = await app.peerRuns.repositoryFor(c.req.raw.headers, await readBody(c.req.raw));

      return answer ? c.json(answer) : c.json(UNKNOWN_INSTANCE, 401);
    })
    // Another linked instance's owner pressed Start on a to-do both hold, to run it here.
    .post(LINK_TODO_PATH, linked(app.link), async (c) => {
      const answer = await app.todos.fromPeer(c.req.raw.headers, await readBody(c.req.raw));

      return answer ? c.json(answer) : c.json(UNKNOWN_INSTANCE, 401);
    });

import {
  LINK_ACCEPT_PATH,
  LINK_BACKEND_PATH,
  LINK_CERTIFICATE_PATH,
  LINK_CHAT_PATH,
  LINK_CHATS_PATH,
  LINK_CLAIM_PATH,
  LINK_DISMISSALS_PATH,
  LINK_FRAME_CHAT_PATH,
  LINK_MEMBERSHIP_PATH,
  LINK_NOW_PATH,
  LINK_PAIR_PATH,
  LINK_RECORDS_PATH,
  LINK_REPORT_PATH,
  LINK_REPOSITORY_PATH,
  LINK_RUN_BUNDLE_PATH,
  LINK_RUN_PATH,
  LINK_SYNC_PATH,
  LINK_TODO_PATH,
} from '@visor/shared/link';
import { type Context, Hono } from 'hono';

import { readBody } from '~/lib/http/response.server';
import { linked, type LinkedEnv, UNKNOWN_INSTANCE } from '~/server/link/middleware';
import { PAIRING_BODY_BYTES } from '~/server/link/pairing';
import { RECORDS_BODY_BYTES } from '~/server/link/records';
import { LINK_BODY_BYTES } from '~/server/link/trade';
import type { Application } from '~/server/runtime/application.ts';

const known = <T extends object>(c: Context<LinkedEnv>, value: T | undefined) =>
  value ? c.json(value) : c.json(UNKNOWN_INSTANCE, 401);

export const createLinkedServerRoutes = (
  app: Pick<
    Application,
    'link' | 'linkedChats' | 'peerRuns' | 'todos' | 'pairing' | 'sharing' | 'notices'
  >,
) =>
  new Hono<LinkedEnv>()
    .post(LINK_ACCEPT_PATH, async (c) => {
      const group = await app.link.accept(await readBody(c.req.raw));

      return group ? c.json(group) : c.json({ error: 'That invite is used up or expired.' }, 403);
    })
    // Linking with a matching code, before either can sign for the other: limited, and nothing
    // secret until both owners confirm.
    .post(LINK_PAIR_PATH, async (c) => {
      const { status, body } = await app.pairing.receive(
        await readBody(c.req.raw, PAIRING_BODY_BYTES),
        c.env.address,
      );

      return c.json(body, status);
    })
    // Another linked instance asks this one, which holds the group's authority, for its certificate.
    .post(LINK_CERTIFICATE_PATH, linked(app.link, 8192), async (c) =>
      c.json(await app.sharing.signForMember(c.var.caller.url, await readBody(c.req.raw, 8192))),
    )
    .post(LINK_SYNC_PATH, linked(app.link, LINK_BODY_BYTES), async (c) =>
      known(c, await app.link.receive(c.var.caller, await readBody(c.req.raw, LINK_BODY_BYTES))),
    )
    // A member asks this instance, which leads, to add or remove one or to hand the lead on.
    .post(LINK_MEMBERSHIP_PATH, linked(app.link), async (c) =>
      known(c, await app.link.change(c.var.caller, await readBody(c.req.raw))),
    )
    .post(LINK_RECORDS_PATH, linked(app.link, RECORDS_BODY_BYTES), async (c) =>
      known(c, await app.link.records(await readBody(c.req.raw, RECORDS_BODY_BYTES))),
    )
    .post(LINK_NOW_PATH, linked(app.link), async (c) => known(c, await app.link.nowFor()))
    .post(LINK_BACKEND_PATH, linked(app.link), async (c) =>
      c.json(await app.link.backendFor(await readBody(c.req.raw))),
    )
    .post(LINK_CLAIM_PATH, linked(app.link), (c) => known(c, app.link.claim()))
    // Another linked instance's agent hands work here as a chat, or carries one on, asks how they
    // are, and hears back how each went.
    .post(LINK_CHAT_PATH, linked(app.link), async (c) =>
      c.json(await app.linkedChats.chatFor(c.var.caller, await readBody(c.req.raw))),
    )
    .post(LINK_CHATS_PATH, linked(app.link), async (c) =>
      c.json(await app.linkedChats.chatsFor(c.var.caller, await readBody(c.req.raw))),
    )
    // Another linked instance's wall frame reads a chat here, as this one's frame would show it.
    .post(LINK_FRAME_CHAT_PATH, linked(app.link), async (c) => {
      const answer = await app.link.frameChatFor(await readBody(c.req.raw));

      if (!answer) return c.json(UNKNOWN_INSTANCE, 401);

      return answer.chat ? c.json(answer.chat) : c.json({ error: 'That chat isn’t shown.' }, 404);
    })
    .post(LINK_REPORT_PATH, linked(app.link), async (c) =>
      c.json(await app.linkedChats.reportFor(c.var.caller, await readBody(c.req.raw))),
    )
    // Another linked instance runs a part of its split here, looks at it, tells it something,
    // stops it, and takes its branch home.
    .post(LINK_RUN_PATH, linked(app.link), async (c) =>
      c.json(await app.peerRuns.runFor(c.var.caller, await readBody(c.req.raw))),
    )
    .post(LINK_RUN_BUNDLE_PATH, linked(app.link), async (c) =>
      app.peerRuns.bundleFor(c.var.caller, await readBody(c.req.raw)),
    )
    .post(LINK_REPOSITORY_PATH, linked(app.link), async (c) =>
      c.json(await app.peerRuns.repositoryFor(await readBody(c.req.raw))),
    )
    // Another linked instance's owner pressed Start on a todo both hold, to run it here.
    .post(LINK_TODO_PATH, linked(app.link), async (c) =>
      c.json(await app.todos.fromPeer(c.var.caller, await readBody(c.req.raw))),
    )
    // The owner dismissed or restored Needs you rows on another linked instance.
    .post(LINK_DISMISSALS_PATH, linked(app.link, RECORDS_BODY_BYTES), async (c) =>
      c.json(await app.notices.dismissals.receive(await readBody(c.req.raw, RECORDS_BODY_BYTES))),
    );

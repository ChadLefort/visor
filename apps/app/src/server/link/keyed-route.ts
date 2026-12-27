import {
  LINK_ACCEPT_PATH,
  LINK_BACKEND_PATH,
  LINK_CERTIFICATE_PATH,
  LINK_CHANGED_PATH,
  LINK_CHAT_PATH,
  LINK_CHATS_PATH,
  LINK_CLAIM_PATH,
  LINK_DISMISSALS_PATH,
  LINK_FRAME_CHAT_PATH,
  LINK_FROM_VM_BUNDLE_PATH,
  LINK_FROM_VM_PATH,
  LINK_LINE_PATH,
  LINK_MEMBERSHIP_PATH,
  LINK_NOW_PATH,
  LINK_PAIR_PATH,
  LINK_RECORDS_PATH,
  LINK_REPORT_PATH,
  LINK_REPOSITORY_PATH,
  LINK_RUN_BUNDLE_PATH,
  LINK_RUN_EXEC_PATH,
  LINK_RUN_PATH,
  LINK_SYNC_PATH,
  LINK_TODO_PATH,
  LINK_USAGE_PATH,
  LINK_VM_BUNDLE_PATH,
  LINK_VM_PATH,
} from '@visor/shared/link/link';
import { seenFrom, vmHere } from '@visor/shared/link/vm-address';
import { Hono } from 'hono';
import type { Context } from 'hono';

import { readBody } from '~/lib/http/response.server';
import type { StreamHooks } from '~/lib/http/response.server';
import { parseLinkedChatRequest, parseLinkedReport } from '~/server/chats/linked-chats';
import { parseLinkedChatsAsk } from '~/server/chats/linked-from';
import { parseBackendAction } from '~/server/link/backends';
import { parseFrameChatAsk } from '~/server/link/frame-chats';
import { linked, signedJson, UNKNOWN_INSTANCE } from '~/server/link/middleware';
import type { LinkedEnv } from '~/server/link/middleware';
import { PAIRING_BODY_BYTES } from '~/server/link/pairing';
import { parseRecordsRequest, RECORDS_BODY_BYTES } from '~/server/link/records';
import { parseChange } from '~/server/link/service';
import { LINK_BODY_BYTES, parseExchange } from '~/server/link/trade';
import { parseDismissalTrade } from '~/server/notices/dismissal-sync';
import { parseLinkedRunExec } from '~/server/orchestration/peer-exec';
import {
  parseLinkedRepository,
  parseLinkedRun,
  parseLinkedRunBundle,
} from '~/server/orchestration/peer-runs';
import type { Application } from '~/server/runtime/application.ts';
import { parseCertificateRequest } from '~/server/sharing/group';
import { parseLinkedTodo } from '~/server/todos/peer-start';
import { parseLinkedUsageAsk } from '~/server/usage-history/linked';
import { parseFromVm, parseFromVmBundle } from '~/server/vm-outside/door';
import { parseVmBundleRequest, parseVmRequest } from '~/server/vm-runs/door';

const known = <T extends object>(c: Context<LinkedEnv>, value: T | undefined) =>
  value ? c.json(value) : c.json(UNKNOWN_INSTANCE, 401);

const vmRoutes = ({
  link,
  vmDoor,
  fromVmDoor,
}: Pick<Application, 'link' | 'vmDoor' | 'fromVmDoor'>) =>
  new Hono<LinkedEnv>()
    .post(LINK_VM_PATH, signedJson(link, parseVmRequest), async (c) =>
      c.json(await vmDoor.vmFor(c.var.caller, c.req.valid('json'))),
    )
    .post(LINK_VM_BUNDLE_PATH, signedJson(link, parseVmBundleRequest), async (c) =>
      vmDoor.vmBundleFor(c.var.caller, c.req.valid('json')),
    )
    .post(LINK_FROM_VM_PATH, signedJson(link, parseFromVm), async (c) => {
      const { from, ...asked } = c.req.valid('json');

      return c.json(await fromVmDoor.callFor(seenFrom(vmHere(from), c.var.caller), asked));
    })
    .post(LINK_FROM_VM_BUNDLE_PATH, signedJson(link, parseFromVmBundle), async (c) => {
      const { from, ...asked } = c.req.valid('json');

      return fromVmDoor.callForBundle(seenFrom(vmHere(from), c.var.caller), asked);
    });

type LinkedApp = Pick<
  Application,
  'linkedChats' | 'peerRuns' | 'todos' | 'usageHistory' | 'pairing' | 'sharing'
> &
  Pick<Application, 'link' | 'vmDoor' | 'fromVmDoor' | 'notices'>;

const ownerRoutes = (app: Pick<LinkedApp, 'link' | 'todos' | 'notices' | 'usageHistory'>) =>
  new Hono<LinkedEnv>()
    .post(LINK_TODO_PATH, signedJson(app.link, parseLinkedTodo), async (c) =>
      c.json(await app.todos.fromPeer(c.var.caller, c.req.valid('json'))),
    )
    .post(
      LINK_DISMISSALS_PATH,
      signedJson(app.link, parseDismissalTrade, RECORDS_BODY_BYTES),
      async (c) => c.json(await app.notices.dismissals.receive(c.req.valid('json'))),
    )
    .post(LINK_USAGE_PATH, signedJson(app.link, parseLinkedUsageAsk), async (c) =>
      c.json(await app.usageHistory.own(c.req.valid('json').range)),
    );

export const createLinkedServerRoutes = (
  app: LinkedApp,
  streamed: (request: Request) => Omit<StreamHooks, 'authorized'>,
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
    .post(LINK_CERTIFICATE_PATH, signedJson(app.link, parseCertificateRequest, 8192), async (c) =>
      c.json(await app.sharing.signForMember(c.var.caller.url, c.req.valid('json'))),
    )
    .post(LINK_SYNC_PATH, signedJson(app.link, parseExchange, LINK_BODY_BYTES), async (c) =>
      known(c, await app.link.receive(c.var.caller, c.req.valid('json'))),
    )
    .post(LINK_MEMBERSHIP_PATH, signedJson(app.link, parseChange), async (c) =>
      known(c, await app.link.change(c.var.caller, c.req.valid('json'))),
    )
    .post(
      LINK_RECORDS_PATH,
      signedJson(app.link, parseRecordsRequest, RECORDS_BODY_BYTES),
      async (c) => known(c, await app.link.records(c.req.valid('json'))),
    )
    .post(LINK_NOW_PATH, linked(app.link), async (c) =>
      c.json(await app.link.nowFor(c.var.caller.url)),
    )
    .post(LINK_CHANGED_PATH, linked(app.link), (c) => {
      app.link.heardChange(c.var.caller.url);

      return c.json({ ok: true });
    })
    .post(
      LINK_LINE_PATH,
      signedJson(app.link, (input) => input),
      (c) => app.link.openLine(c.var.caller, c.req.raw, streamed(c.req.raw)),
    )
    .post(LINK_BACKEND_PATH, signedJson(app.link, parseBackendAction), async (c) =>
      c.json(await app.link.backendFor(c.req.valid('json'))),
    )
    .post(LINK_CLAIM_PATH, linked(app.link), (c) => known(c, app.link.claim()))
    .post(LINK_CHAT_PATH, signedJson(app.link, parseLinkedChatRequest), async (c) =>
      c.json(await app.linkedChats.chatFor(c.var.caller, c.req.valid('json'))),
    )
    .route('/', vmRoutes(app))
    .post(LINK_CHATS_PATH, signedJson(app.link, parseLinkedChatsAsk), async (c) =>
      c.json(await app.linkedChats.chatsFor(c.var.caller, c.req.valid('json'))),
    )
    .post(LINK_FRAME_CHAT_PATH, signedJson(app.link, parseFrameChatAsk), async (c) => {
      const answer = await app.link.frameChatFor(c.req.valid('json'));

      return answer.chat ? c.json(answer.chat) : c.json({ error: 'That chat isn’t shown.' }, 404);
    })
    .post(LINK_REPORT_PATH, signedJson(app.link, parseLinkedReport), async (c) =>
      c.json(await app.linkedChats.reportFor(c.var.caller, c.req.valid('json'))),
    )
    .post(LINK_RUN_PATH, signedJson(app.link, parseLinkedRun), async (c) =>
      c.json(await app.peerRuns.runFor(c.var.caller, c.req.valid('json'))),
    )
    .post(LINK_RUN_BUNDLE_PATH, signedJson(app.link, parseLinkedRunBundle), async (c) =>
      app.peerRuns.bundleFor(c.var.caller, c.req.valid('json')),
    )
    .post(LINK_RUN_EXEC_PATH, signedJson(app.link, parseLinkedRunExec), async (c) =>
      c.json(await app.peerRuns.execFor(c.var.caller, c.req.valid('json'))),
    )
    .post(LINK_REPOSITORY_PATH, signedJson(app.link, parseLinkedRepository), async (c) =>
      c.json(await app.peerRuns.repositoryFor(c.req.valid('json'))),
    )
    .route('/', ownerRoutes(app));

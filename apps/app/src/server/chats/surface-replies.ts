import type { Context } from '@earendil-works/chord/context';
import { defineDoc } from '@earendil-works/pi-durable';
import type { Conversation, ConversationId, Harness, Tx } from '@earendil-works/pi-durable';
import { isChat } from '@visor/shared/chats/ticket';
import type { Ticket } from '@visor/shared/chats/ticket';

import { LATEST_DOC_OPTIONS } from '~/server/database/document-options';
import type { FeatureContext } from '~/server/runtime/feature-context';

/**
 * A reply to something the owner said on another surface, by what they said there: on its way,
 * out at `sent`, or `failed` to reach them. `missed` keeps an earlier reply that failed in view
 * until the owner opens the chat in the app.
 */
type SurfaceReply = { asked: string; sent?: string; failed?: true; missed?: true };

export type SurfaceReplies = Record<string, SurfaceReply>;

const KEPT = 200;

const SurfaceRepliesDoc = defineDoc<{ chats: SurfaceReplies }>({
  kind: 'durable.surface-replies',
  version: 1,
  ...LATEST_DOC_OPTIONS,
  initial: () => ({ chats: {} }),
});

type Store = Pick<FeatureContext, 'root' | 'context'>;

const recordAsked = ({ root, context }: Store, chat: string, asked: string) =>
  root().commit(async (tx) => {
    const { chats } = await tx.doc(SurfaceRepliesDoc, root().id);
    const before = chats[chat];
    const missed = before?.failed === true || before?.missed === true;

    delete chats[chat];
    chats[chat] = { asked, ...(missed ? { missed } : {}) };

    for (const key of Object.keys(chats).slice(0, -KEPT)) delete chats[key];
  }, context);

export const recordReplied = (
  { root, context }: Store,
  chat: string,
  asked: string,
  sent: string | undefined,
) =>
  root().commit(async (tx) => {
    const reply = (await tx.doc(SurfaceRepliesDoc, root().id)).chats[chat];

    if (reply?.asked !== asked) return;

    if (sent) reply.sent = sent;
    else reply.failed = true;
  }, context);

export const askOnSurface = async <T>(
  store: Store,
  chat: string,
  asked: string,
  send: () => Promise<T>,
) => {
  await recordAsked(store, chat, asked);

  return send().catch(async (error: unknown) => {
    await recordReplied(store, chat, asked, undefined);

    throw error;
  });
};

export const failUnsettled = ({ root, context }: Store, prefix: string) =>
  root().commit(async (tx) => {
    const { chats } = await tx.doc(SurfaceRepliesDoc, root().id);

    for (const reply of Object.values(chats)) {
      if (reply.asked.startsWith(prefix) && !reply.sent && !reply.failed) reply.failed = true;
    }
  }, context);

export const clearMissed = async (tx: Tx, root: ConversationId, chat: string) => {
  const reply = (await tx.doc(SurfaceRepliesDoc, root)).chats[chat];

  if (reply?.missed) delete reply.missed;
};

export const readSurfaceReplies = async (
  harness: Harness,
  root: Conversation,
  context: Context,
): Promise<SurfaceReplies> =>
  (await harness.snapshot(SurfaceRepliesDoc, root.id, context))?.chats ?? {};

const unheard = (reply: SurfaceReply) => reply.failed === true || reply.missed === true;

export const undelivered = (replies: SurfaceReplies) =>
  new Set(Object.entries(replies).flatMap(([chat, reply]) => (unheard(reply) ? [chat] : [])));

/**
 * Marks a chat whose latest answer is the reply to what the owner said on its surface, while it's
 * on its way or once it's out. An answer after that one, like a report Visor started on its own or
 * a turn in the app, a reply that couldn't go out, and one the owner hasn't seen since an earlier
 * one couldn't, leave the chat as it was. A ticket's stages wait on the owner in the app.
 */
export const withSurfaceReply = (ticket: Ticket, replies: SurfaceReplies): Ticket => {
  const reply = replies[ticket.key];

  if (!isChat(ticket) || !reply || unheard(reply)) return ticket;

  if (reply.sent && ticket.completion && ticket.completion.at > reply.sent) return ticket;

  return { ...ticket, repliedThere: true };
};

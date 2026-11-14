import type { Context } from '@earendil-works/chord/context';
import { type Conversation, defineDoc, type Harness } from '@earendil-works/pi-durable';
import {
  LINK_CHATS_PATH,
  type LinkedChatState,
  LinkedChatStatesSchema,
  type LinkedReport,
  type LinkMember,
  type RemoteChat,
} from '@visor/shared/link';
import type { LinkedWaiting } from '@visor/shared/types';

import { LATEST_DOC_OPTIONS } from '@/server/database/document-options';
import { requireItem, type StoredItem } from '@/server/workflow/documents';

/** A chat this conversation started on another linked instance, and what it last waited on there. */
type RemoteChatRecord = {
  url: string;
  name: string;
  key: string;
  summary: string;
  waiting?: LinkedWaiting;
};

/** The chats a conversation started on other instances, in the order they started. */
export const RemoteChatsDoc = defineDoc<{ chats: RemoteChatRecord[] }>({
  kind: 'durable.remote-chats',
  version: 1,
  ...LATEST_DOC_OPTIONS,
  initial: () => ({ chats: [] }),
});

type RemoteChatsOptions = {
  conversationFor: (key: string) => Promise<Conversation>;
  harness: () => Harness;
  /** Another linked instance, by address, for its current name. */
  other: (url: string) => LinkMember | undefined;
  ask: (url: string, path: typeof LINK_CHATS_PATH, body: unknown) => Promise<unknown>;
  context: Context;
};

const sameChat = (url: string, key: string) => (chat: RemoteChatRecord) =>
  chat.url === url && chat.key === key;

// Each of an instance's chats by its place among the ones started there, from 1.
const numbered = (chats: readonly RemoteChatRecord[]) =>
  chats.map((chat, index) => ({
    ...chat,
    number: chats.slice(0, index + 1).filter((item) => item.url === chat.url).length,
  }));

// The instance's answer, or nothing when it couldn't be reached or answered oddly.
const statesOn = async (
  { ask }: Pick<RemoteChatsOptions, 'ask'>,
  url: string,
  origin: string,
  keys: string[],
) => {
  try {
    const answer = LinkedChatStatesSchema.safeParse(
      await ask(url, LINK_CHATS_PATH, { origin, keys }),
    );

    return answer.success ? answer.data.chats : undefined;
  } catch {
    // An instance that's asleep or offline still has its chats; they show without how they are.

    return undefined;
  }
};

// The latest chat still waiting on the owner, on the conversation for its Needs you row.
const showLatestWait = (item: StoredItem, chats: readonly RemoteChatRecord[]) => {
  const latest = chats.findLast((record) => record.waiting);

  if (latest?.waiting)
    item.remoteWaiting = {
      instance: { url: latest.url, name: latest.name },
      chat: { key: latest.key, summary: latest.summary },
      kind: latest.waiting,
    };
  else delete item.remoteWaiting;
};

type States = Map<string, LinkedChatState[] | undefined>;

// A chat whose wait can't be answered any more: its instance left the link, or answered without it.
const goneWith =
  ({ other }: Pick<RemoteChatsOptions, 'other'>, answers: States) =>
  ({ url, key }: RemoteChatRecord) =>
    !other(url) || answers.get(url)?.every((state) => state.key !== key) === true;

/**
 * The chats each conversation started on other linked instances: kept as each starts, marked with
 * what its reports say it waits on the owner for there, and listed with how each is getting on.
 */
export const createRemoteChats = (options: RemoteChatsOptions) => {
  const { conversationFor, context } = options;

  const read = async (key: string) => {
    const conversation = await conversationFor(key);

    return numbered(
      (await options.harness().snapshot(RemoteChatsDoc, conversation.id, context))?.chats ?? [],
    );
  };

  // Changes what the conversation's chats wait on, and shows the latest wait left.
  const changeWaits = async (key: string, change: (chats: RemoteChatRecord[]) => void) => {
    const conversation = await conversationFor(key);

    await conversation.commit(async (tx) => {
      const { chats } = await tx.doc(RemoteChatsDoc, conversation.id);

      change(chats);
      showLatestWait(await requireItem(tx, conversation.id), chats);
    }, context);
  };

  // Asks each instance how the conversation's chats there are, by instance.
  const statesOf = async (key: string, chats: readonly RemoteChatRecord[]): Promise<States> => {
    const urls = [...new Set(chats.map((chat) => chat.url))];

    return new Map(
      await Promise.all(
        urls.map(
          async (url) =>
            [
              url,
              await statesOn(
                options,
                url,
                key,
                chats.filter((chat) => chat.url === url).map((chat) => chat.key),
              ),
            ] as const,
        ),
      ),
    );
  };

  return {
    /** Keeps a chat the conversation started on another instance; one carried on is kept once. */
    record: async (key: string, chat: Omit<RemoteChatRecord, 'waiting'>) => {
      const conversation = await conversationFor(key);

      await conversation.commit(async (tx) => {
        const { chats } = await tx.doc(RemoteChatsDoc, conversation.id);
        const kept = chats.find(sameChat(chat.url, chat.key));

        if (kept) kept.summary = chat.summary;
        else chats.push({ ...chat });
      }, context);
    },
    /**
     * Notes what a chat's report says it waits on the owner for there, and puts the latest such wait
     * on the conversation, which Needs you shows as its own row. A chat that's gone waits on nothing.
     */
    note: (caller: LinkMember, { origin, chat, waiting, removed }: LinkedReport) =>
      changeWaits(origin, (chats) => {
        const found = chats.find(sameChat(caller.url, chat.key));

        // One started before chats were kept, so it's kept from its first report. The document's
        // own copy is what changes, not the object pushed into it.
        if (!found && !removed)
          chats.push({ url: caller.url, name: caller.name, key: chat.key, summary: chat.summary });

        const kept = found ?? (removed ? undefined : chats.at(-1));

        if (kept && waiting) kept.waiting = waiting;
        else if (kept) delete kept.waiting;
      }),
    /** A chat the conversation started on another instance, by its key there. */
    find: async (key: string, chat: string) => (await read(key)).find((item) => item.key === chat),
    /**
     * The chats the conversation started, most recently active first, with how each is now; a
     * deleted one is left out, and one on an instance that can't be reached shows as it was. One
     * that's gone, or on an instance no longer linked, stops waiting on the owner.
     */
    list: async (key: string): Promise<RemoteChat[]> => {
      const chats = await read(key);
      const answers = await statesOf(key, chats);
      const gone = goneWith(options, answers);

      if (chats.some((chat) => chat.waiting && gone(chat)))
        await changeWaits(key, (kept) => {
          for (const chat of kept) if (chat.waiting && gone(chat)) delete chat.waiting;
        });

      return chats
        .flatMap(({ url, name, key: chat, summary, number }): RemoteChat[] => {
          const states = answers.get(url);
          const found = states?.find((item) => item.key === chat);

          if (states && !found) return [];

          const instance = { url, name: options.other(url)?.name ?? name };

          if (!found) return [{ instance, key: chat, summary, number }];

          const { key: _key, summary: now, ...state } = found;

          return [{ instance, key: chat, summary: now, number, state }];
        })
        .reverse()
        .sort((first, second) =>
          (second.state?.updatedAt ?? '').localeCompare(first.state?.updatedAt ?? ''),
        );
    },
  };
};

export type RemoteChats = ReturnType<typeof createRemoteChats>;

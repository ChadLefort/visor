import type { Context } from '@earendil-works/chord/context';
import { defineDoc } from '@earendil-works/pi-durable';
import type { Conversation, Harness } from '@earendil-works/pi-durable';
import type { LinkedWaiting } from '@visor/shared/chats/ticket';
import { LINK_CHATS_PATH, LinkedChatStatesSchema } from '@visor/shared/link/link';
import type {
  LinkedChatState,
  LinkedReport,
  LinkMember,
  RemoteChat,
} from '@visor/shared/link/link';
import { TOOL_NAMES } from '@visor/shared/tools/tool-catalog';

import { LATEST_DOC_OPTIONS } from '~/server/database/document-options';
import { offerTools } from '~/server/runtime/offer-tools';
import { requireItem } from '~/server/workflow/documents';
import type { StoredItem } from '~/server/workflow/documents';

/**
 * A chat this conversation started on another linked instance, and what it last waited on there.
 * `pending` is when it was last started or carried on, until it reports; `reported` marks a report
 * that came in while others were pending, until the last of them is in.
 */
type RemoteChatRecord = {
  url: string;
  name: string;
  key: string;
  summary: string;
  waiting?: LinkedWaiting;
  pending?: number;
  reported?: true;
  unheard?: string[];
  heard?: string[];
};

const ROUND_MS = 60 * 60_000;

export const RemoteChatsDoc = defineDoc<{ chats: RemoteChatRecord[] }>({
  kind: 'durable.remote-chats',
  version: 1,
  ...LATEST_DOC_OPTIONS,
  initial: () => ({ chats: [] }),
});

type RemoteChatsOptions = {
  conversationFor: (key: string) => Promise<Conversation>;
  harness: () => Harness;
  other: (url: string) => LinkMember | undefined;
  ask: (url: string, path: typeof LINK_CHATS_PATH, body: unknown) => Promise<unknown>;
  isAway: (url: string) => boolean;
  context: Context;
};

const sameChat = (url: string, key: string) => (chat: RemoteChatRecord) =>
  chat.url === url && chat.key === key;

const numbered = (chats: readonly RemoteChatRecord[]) =>
  chats.map((chat, index) => ({
    ...chat,
    number: chats.slice(0, index + 1).filter((item) => item.url === chat.url).length,
  }));

type Asking = Pick<RemoteChatsOptions, 'ask' | 'isAway'>;

const statesOn = async ({ ask, isAway }: Asking, url: string, origin: string, keys: string[]) => {
  if (isAway(url)) return undefined;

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

const showLatestWait = (item: StoredItem, chats: readonly RemoteChatRecord[]) => {
  const latest = chats.findLast((record) => record.waiting);

  if (latest?.waiting) {
    item.remoteWaiting = {
      instance: { url: latest.url, name: latest.name },
      chat: { key: latest.key, summary: latest.summary },
      kind: latest.waiting,
    };
  } else delete item.remoteWaiting;
};

// The instances whose reports are in once no chat is still pending, and the round they made closed;
// undefined while one is. A chat silent for longer than a round no longer holds the others back.
const closeRound = (chats: RemoteChatRecord[], now: number) => {
  if (chats.some((chat) => chat.pending && now - chat.pending < ROUND_MS)) return undefined;

  const reported = chats.filter((chat) => chat.reported);

  for (const chat of reported) delete chat.reported;

  return [...new Set(reported.map((chat) => chat.name))];
};

const isCovered = (kept: RemoteChatRecord, heard: string[] | undefined) => {
  const unheard = kept.unheard ?? [];
  const last = unheard.findLastIndex((message) => heard?.includes(message));
  const left = heard ? unheard.slice(last + 1) : [];

  if (heard) kept.heard = [...heard];

  if (left.length) kept.unheard = left;
  else delete kept.unheard;

  return !left.length;
};

const awaitAnswer = (kept: RemoteChatRecord, message: string | undefined) => {
  if (message && (kept.heard?.includes(message) || kept.unheard?.includes(message))) return;

  if (message) kept.unheard = [...(kept.unheard ?? []), message];

  kept.pending = Date.now();
};

// What a chat's report changes among the conversation's chats: what it waits on, and the round it
// may close. One started before chats were kept is kept from its first report; the document's own
// copy is what changes, not the object pushed into it.
const noteReport = (
  chats: RemoteChatRecord[],
  caller: LinkMember,
  { chat, waiting, removed, owed, heard }: LinkedReport,
  now: number,
) => {
  const found = chats.find(sameChat(caller.url, chat.key));

  if (!found && !removed) {
    chats.push({ url: caller.url, name: caller.name, key: chat.key, summary: chat.summary });
  }

  const kept = found ?? (removed ? undefined : chats.at(-1));
  const tells = !removed || owed === true || kept?.pending !== undefined;

  if (kept && waiting) kept.waiting = waiting;
  else if (kept) delete kept.waiting;

  if (kept && isCovered(kept, removed ? undefined : heard)) delete kept.pending;

  if (kept && tells) kept.reported = true;

  const round = closeRound(chats, now);

  return { round, tells: tells || Boolean(round?.length) };
};

type States = Map<string, LinkedChatState[] | undefined>;

const goneWith =
  ({ other }: Pick<RemoteChatsOptions, 'other'>, answers: States) =>
  ({ url, key }: RemoteChatRecord) =>
    !other(url) || answers.get(url)?.every((state) => state.key !== key) === true;

const statesOf = async (
  options: Asking,
  key: string,
  chats: readonly RemoteChatRecord[],
): Promise<States> => {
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

const listedWith =
  ({ other }: Pick<RemoteChatsOptions, 'other'>) =>
  ({ url, name, key, summary, number }: ReturnType<typeof numbered>[number]) => ({
    instance: { url, name: other(url)?.name ?? name },
    key,
    summary,
    number,
  });

export const createRemoteChats = (options: RemoteChatsOptions) => {
  const { conversationFor, context } = options;

  const read = async (key: string) => {
    const conversation = await conversationFor(key);

    return numbered(
      (await options.harness().snapshot(RemoteChatsDoc, conversation.id, context))?.chats ?? [],
    );
  };

  // Changes the conversation's chats, and shows the latest wait left. A conversation with chats
  // elsewhere hears their reports, so it has `nothing_to_add` from its first hand-off on, and before
  // a report goes in, even when it handed the chat off before Visor held the tool back.
  const changeChats = async <T>(key: string, change: (chats: RemoteChatRecord[]) => T) => {
    const conversation = await conversationFor(key);

    return conversation.commit(async (tx) => {
      const { chats } = await tx.doc(RemoteChatsDoc, conversation.id);

      const changed = change(chats);
      const item = await requireItem(tx, conversation.id);

      showLatestWait(item, chats);
      await offerTools(tx, conversation.id, [TOOL_NAMES.nothing_to_add]);

      return changed;
    }, context);
  };

  return {
    record: async (
      key: string,
      {
        message,
        ...chat
      }: Pick<RemoteChatRecord, 'url' | 'name' | 'key' | 'summary'> & {
        message?: string | undefined;
      },
      continued = false,
    ) => {
      await changeChats(key, (chats) => {
        const kept = chats.find(sameChat(chat.url, chat.key));

        if (kept) {
          kept.summary = chat.summary;

          if (continued) awaitAnswer(kept, message);
        } else chats.push({ ...chat, pending: Date.now() });
      });
    },
    note: (caller: LinkMember, report: LinkedReport) =>
      changeChats(report.origin, (chats) => noteReport(chats, caller, report, Date.now())),
    find: async (key: string, chat: string) => (await read(key)).find((item) => item.key === chat),
    recorded: async (key: string): Promise<RemoteChat[]> =>
      (await read(key)).map(listedWith(options)),
    list: async (key: string): Promise<RemoteChat[]> => {
      const chats = await read(key);
      const answers = await statesOf(options, key, chats);
      const gone = goneWith(options, answers);
      const listed = listedWith(options);

      if (chats.some((chat) => chat.waiting && gone(chat))) {
        await changeChats(key, (kept) => {
          for (const chat of kept) if (chat.waiting && gone(chat)) delete chat.waiting;
        });
      }

      return chats
        .flatMap((chat): RemoteChat[] => {
          const states = answers.get(chat.url);
          const found = states?.find((item) => item.key === chat.key);

          if (states && !found) return [];

          if (!found) return [listed(chat)];

          const { key: _key, summary, ...state } = found;

          return [{ ...listed(chat), summary, state }];
        })
        .reverse()
        .sort(
          (first, second) =>
            Number(second.state?.status === 'running') -
              Number(first.state?.status === 'running') ||
            (second.state?.updatedAt ?? '').localeCompare(first.state?.updatedAt ?? ''),
        );
    },
  };
};

export type RemoteChats = ReturnType<typeof createRemoteChats>;

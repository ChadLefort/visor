import type { Context } from '@earendil-works/chord/context';
import { type Conversation, defineDoc } from '@earendil-works/pi-durable';
import type { HandOff, HandOffInput } from '@visor/shared/hand-offs';
import type { LinkedChat, LinkedChatRequest, LinkMember } from '@visor/shared/link';
import { WorkflowControlError } from '@visor/shared/responses';
import type { ModelChoice } from '@visor/shared/types';

import { LATEST_DOC_OPTIONS } from '~/server/database/document-options';
import { requireItem } from '~/server/workflow/documents';

import { RemoteChatsDoc } from './remote-chats';
import { limitsOf, originOf, repositoryOf, type StartChatOn } from './start-chat-tool';

/** The prompt stays for a retry; the page sees the rest. */
type StoredHandOff = HandOff & { prompt: string };

export const HandOffsDoc = defineDoc<{ items: Record<string, StoredHandOff> }>({
  kind: 'durable.hand-offs',
  version: 1,
  ...LATEST_DOC_OPTIONS,
  initial: () => ({ items: {} }),
});

// A plain copy, so nothing outside the transaction holds the document's own objects.
const plain = ({ instance, model, chat, ...rest }: StoredHandOff): StoredHandOff => ({
  ...rest,
  instance: { ...instance },
  ...(model ? { model: { ...model } } : {}),
  ...(chat ? { chat: { ...chat } } : {}),
});

const copy = (items: Record<string, StoredHandOff>) =>
  Object.fromEntries(Object.entries(items).map(([id, handOff]) => [id, plain(handOff)]));

export const visibleHandOffs = (items: Record<string, StoredHandOff>): HandOff[] =>
  Object.values(copy(items)).map(({ prompt: _prompt, ...handOff }) => handOff);

type Origin = Pick<LinkedChatRequest, 'origin' | 'guarded' | 'sandboxed' | 'repository'>;

type HandOffsOptions = {
  startOn: StartChatOn;
  /** The linked instance an address belongs to, for naming one that didn't answer. */
  instance: (url: string) => LinkMember | undefined;
  conversationFor: (key: string) => Promise<Conversation>;
  context: Context;
};

const reason = (error: unknown) =>
  error instanceof Error && error.message ? error.message : 'It failed.';

type Attempt = {
  id: string;
  url: string;
  prompt: string;
  origin: Origin;
  model?: ModelChoice;
  /** A chat started there before, to carry on. */
  chat?: LinkedChat;
};

// Asks the instance to start the chat, or carry one on, keeping how it went either way.
const attemptWith =
  ({ startOn, instance }: Pick<HandOffsOptions, 'startOn' | 'instance'>) =>
  async ({ id, url, prompt, origin, model, chat: carried }: Attempt): Promise<StoredHandOff> => {
    const tried = {
      id,
      prompt,
      ...(model ? { model } : {}),
      ...(carried ? { continued: true as const, chat: { ...carried } } : {}),
    };

    try {
      const chat = await startOn(url, {
        idempotencyKey: id,
        prompt,
        ...origin,
        ...(model ? { model } : {}),
        ...(carried ? { continue: carried.key } : {}),
      });

      return {
        ...tried,
        instance: { url: chat.instance.url, name: chat.instance.name },
        status: 'started',
        chat: { key: chat.key, summary: chat.summary },
      };
    } catch (error) {
      return {
        ...tried,
        instance: { url, name: instance(url)?.name ?? url },
        status: 'failed',
        error: reason(error),
      };
    }
  };

// Where a conversation is, for the chat to link back to, with a ticket's rules and a sandbox
// carried over as `start_chat` does, and the hand-offs it has kept.
const recordsWith = ({
  conversationFor,
  context,
}: Pick<HandOffsOptions, 'conversationFor' | 'context'>) => ({
  read: async (key: string) => {
    const conversation = await conversationFor(key);

    const { origin, items, folder, chats } = await conversation.commit(async (tx) => {
      const item = await requireItem(tx, conversation.id);
      const kept = copy((await tx.doc(HandOffsDoc, conversation.id)).items);

      return {
        origin: { origin: originOf(item), ...limitsOf(item) },
        items: kept,
        folder: item.sourceRepo,
        chats: (await tx.doc(RemoteChatsDoc, conversation.id)).chats.map(
          ({ url, key, summary }) => ({ url, key, summary }),
        ),
      };
    }, context);

    const summaryOf = (url: string, key: string) =>
      chats.find((chat) => chat.url === url && chat.key === key)?.summary;

    return { origin: { ...origin, ...(await repositoryOf(folder)) }, items, summaryOf };
  },
  keep: async (key: string, handOffs: StoredHandOff[]) => {
    const conversation = await conversationFor(key);

    await conversation.commit(async (tx) => {
      const { items } = await tx.doc(HandOffsDoc, conversation.id);

      for (const handOff of handOffs) items[handOff.id] = handOff;
    }, context);
  },
});

// Each instance a message mentions, then each chat on one it carries on, keeping any that already
// started for this request. A chat carried on keeps the summary it had when it was started.
const attemptAllWith =
  (attempt: ReturnType<typeof attemptWith>) =>
  (
    requestId: string,
    origin: Origin,
    { instances, chats = [], prompt, model }: HandOffInput,
    kept: Record<string, StoredHandOff>,
    summaryOf: (url: string, key: string) => string | undefined,
  ) =>
    Promise.all(
      [
        ...[...new Set(instances)].map((url) => ({ url })),
        ...chats.map(({ url, key }) => ({
          url,
          chat: { key, summary: summaryOf(url, key) ?? key },
        })),
      ].map((target, index) => {
        const id = `${requestId}-${index}`;
        const done = kept[id];

        return done?.status === 'started'
          ? done
          : attempt({ id, prompt, origin, ...(model ? { model } : {}), ...target });
      }),
    );

const shown = (handOffs: StoredHandOff[]) =>
  visibleHandOffs(Object.fromEntries(handOffs.map((handOff) => [handOff.id, handOff])));

/**
 * Starting a message's chats on the linked instances it mentions, as the owner sends it. Each is
 * kept with how it went, so a chat that started isn't started again when the same message is
 * sent again, and one that didn't can be retried from its card.
 */
export const createHandOffs = (options: HandOffsOptions) => {
  const attempt = attemptWith(options);
  const attemptAll = attemptAllWith(attempt);
  const { read, keep } = recordsWith(options);

  return {
    /** Hands a message in a conversation to the instances it mentions, before it goes in. */
    handOff: async (key: string, requestId: string, input: HandOffInput) => {
      const { origin, items, summaryOf } = await read(key);
      const handOffs = await attemptAll(requestId, origin, input, items, summaryOf);

      await keep(key, handOffs);

      return shown(handOffs);
    },
    /** Tries a hand-off that failed again, on its model or, when asked, the instance's default. */
    retry: async (key: string, { id, withoutModel }: { id: string; withoutModel?: true }) => {
      const { origin, items } = await read(key);
      const found = items[id];

      if (!found) throw new WorkflowControlError('invalid-request', 'That hand-off is gone.');

      if (found.status === 'started') return shown([found])[0];

      const model = withoutModel ? undefined : found.model;
      const { url } = found.instance;

      const handOff = await attempt({
        id,
        url,
        prompt: found.prompt,
        origin,
        ...(model ? { model } : {}),
        ...(found.continued && found.chat ? { chat: found.chat } : {}),
      });

      await keep(key, [handOff]);

      return shown([handOff])[0];
    },
  };
};

export type HandOffs = ReturnType<typeof createHandOffs>;

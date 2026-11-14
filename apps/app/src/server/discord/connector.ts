import { defineDoc } from '@earendil-works/pi-durable';
import { AsyncRetryer } from '@tanstack/pacer/async-retryer';
import type { ImageAttachment } from '@visor/shared/images/attachments';
import type { DiscordStatus } from '@visor/shared/integrations/discord';
import { type VoiceClip, voiceMessage } from '@visor/shared/speech';
import type { Ticket } from '@visor/shared/types';

import { askOnSurface, readSurfaceReplies, undelivered } from '@/server/chats/surface-replies';
import { firstLine } from '@/server/chats/text';
import { type ChatTurn, pendingQuestion } from '@/server/chats/turn';
import { LATEST_DOC_OPTIONS } from '@/server/database/document-options';
import type { FeatureContext } from '@/server/runtime/feature-context';
import { startBackgroundTask } from '@/server/runtime/harness';

import { chunks, discordMarkdown } from './format';
import type { DiscordChoice, DiscordGateway, DiscordHandlers, DiscordInbound } from './gateway';
import {
  ANSWER_BUTTON,
  type DiscordHome,
  type DiscordReplyInput,
  type DiscordReplyTask,
  questionTag,
} from './reply-task';

/** Which chat each DM or thread talks to; a DM moves on to a new chat after `/new`. */
const DiscordDoc = defineDoc<{ channels: Record<string, string> }>({
  kind: 'durable.discord',
  version: 1,
  ...LATEST_DOC_OPTIONS,
  initial: () => ({ channels: {} }),
});

export type DiscordSettings = {
  gateway: DiscordGateway;
  /** Only these Discord users reach Visor; everyone else is ignored. */
  allowedUsers: string[];
  /** Where crons post their replies. */
  homeChannel?: string;
};

export type ConnectorOptions = DiscordSettings &
  FeatureContext & {
    replyTask: DiscordReplyTask;
    createChat: (input: {
      content: string;
      images: ImageAttachment[];
      mode: 'folder';
    }) => Promise<Ticket>;
    message: (
      chat: string,
      content: string,
      requestId: string,
      images: ImageAttachment[],
    ) => Promise<unknown>;
    readTurn: (chat: string) => Promise<ChatTurn>;
    /** Whisper, for voice messages: what was said, and the recording kept for the app. */
    hear?: (audio: Uint8Array) => Promise<{ text: string; clip: VoiceClip }>;
  };

// Thread names are capped at 100 characters, and the first line reads best.
const threadName = (content: string) => firstLine(content, 90, 'Chat with Visor');

const rejectedToken = (error: unknown) =>
  typeof error === 'object' && error !== null && 'code' in error && error.code === 'TokenInvalid';

// Pacer takes any AbortError as its own abort and stops without a word, so one from Discord
// while the connector is open becomes a plain failure that's tried again.
const aborted = (error: unknown) =>
  typeof error === 'object' && error !== null && 'name' in error && error.name === 'AbortError';

const gatewayAbort = (error: unknown) =>
  (error instanceof Error && error.message) || 'Discord stopped connecting.';

type Connector = {
  options: ConnectorOptions;
  allowed: Set<string>;
  status: DiscordStatus;
  /** Messages take turns choosing their chat, so two first DMs at once don't start two chats. */
  conversing: Promise<unknown>;
};

const linkedChannels = async ({ options }: Connector) =>
  (await options.harness().snapshot(DiscordDoc, options.root().id, options.context))?.channels;

const chatFor = async (connector: Connector, channel: string) =>
  (await linkedChannels(connector))?.[channel];

const link = ({ options }: Connector, channel: string, chat: string | undefined) =>
  options.root().commit(async (tx) => {
    const { channels } = await tx.doc(DiscordDoc, options.root().id);

    if (chat) channels[channel] = chat;
    else delete channels[channel];
  }, options.context);

const reply = ({ options }: Connector, input: DiscordReplyInput) =>
  options.root().commit(async (tx) => {
    await startBackgroundTask(tx, options.replyTask, input);
  }, options.context);

// A chat removed in the app can't be read anymore, so the channel starts a new one.
const continueChat = async (
  connector: Connector,
  chat: string,
  message: DiscordInbound,
  channel: string,
) => {
  const turn = await connector.options
    .readTurn(chat)
    .catch(() => /* A deleted Discord chat needs a replacement conversation. */ undefined);

  if (!turn) return false;

  // What the owner writes here gets its reply here, so Needs you leaves it to Discord.
  await askOnSurface(connector.options, chat, message.id, async () => {
    await connector.options.message(chat, message.content, `discord:${message.id}`, message.images);
    await reply(connector, {
      chat,
      channel,
      asked: message.id,
      ...(turn.messages.at(-1) ? { after: turn.messages.at(-1)?.id } : {}),
      source: { channel: message.channelId, message: message.id },
      ...(message.audio ? { voice: true } : {}),
    });
  });

  return true;
};

const talk = async (connector: Connector, message: DiscordInbound, channel: string) => {
  const existing = await chatFor(connector, channel);

  // 👀 until the reply goes out, like Hermes.
  await connector.options.gateway.react(message.channelId, message.id, '👀', true).catch(() => {
    /* An optional reaction must not prevent the message reaching Visor. */
  });

  if (existing && (await continueChat(connector, existing, message, channel))) return;

  const chat = await connector.options.createChat({
    content: message.content || 'Have a look at these images.',
    images: message.images,
    mode: 'folder',
  });

  await link(connector, channel, chat.key);
  await askOnSurface(connector.options, chat.key, message.id, () =>
    reply(connector, {
      chat: chat.key,
      channel,
      asked: message.id,
      source: { channel: message.channelId, message: message.id },
      ...(message.audio ? { voice: true } : {}),
    }),
  );
};

const converse = (connector: Connector, message: DiscordInbound, channel: string) => {
  const talking = connector.conversing.then(() => talk(connector, message, channel));

  connector.conversing = talking.catch(() => {
    /* The caller receives the failure; the next queued message must still run. */
  });

  return talking;
};

// DMs always reach Visor. In a server, an @mention opens a thread for the chat, and messages in
// that thread continue it without another mention, the way Hermes works.
// A voice message reads as what was said, marked so Visor knows it was spoken.
const heard = async (options: ConnectorOptions, message: DiscordInbound) => {
  if (!message.audio) return message;

  if (!options.hear) throw new Error("Visor can't hear voice messages until speech is set up.");

  const { text, clip } = await options.hear(message.audio);

  if (!text) throw new Error("Visor couldn't make out any words in that voice message.");

  return {
    ...message,
    content: [message.content, voiceMessage(text, clip.id)].filter(Boolean).join('\n\n'),
  };
};

// Only messages Visor takes part in are heard, so a voice note elsewhere is never transcribed.
const route = async (connector: Connector, inbound: DiscordInbound) => {
  const { gateway } = connector.options;

  if (!connector.allowed.has(inbound.authorId)) return;

  const linked = inbound.dm || Boolean(await chatFor(connector, inbound.channelId));

  if (!linked && !inbound.mentioned) return;

  const message = await heard(connector.options, inbound);

  if (message.dm && message.content.trim() === '/new') {
    await link(connector, message.channelId, undefined);
    await gateway.send(message.channelId, 'Your next message starts a new chat.');

    return;
  }

  if (!message.content.trim() && !message.images.length) return;

  if (linked) return converse(connector, message, message.channelId);

  const channel = message.thread
    ? message.channelId
    : await gateway.openThread(message.channelId, threadName(message.content), message.id);

  await converse(connector, message, channel);
};

// A press answers the question it was posted with, as if the owner had typed that option.
const choose = async (connector: Connector, choice: DiscordChoice) => {
  const [, chat, tag, index] = ANSWER_BUTTON.exec(choice.buttonId) ?? [];

  if (!connector.allowed.has(choice.authorId) || !chat) return choice.ignore();

  const turn = await connector.options
    .readTurn(chat)
    .catch(() => /* A deleted or unreadable chat cannot accept an old answer button. */ undefined);

  const question = turn && pendingQuestion(turn.messages);

  // A button from an earlier question only turns off, whatever Visor is asking now.
  const option =
    question && questionTag(question.id) === tag ? question.options[Number(index)] : undefined;

  if (!turn || !option) return choice.settle(false);

  await choice.settle(true);
  await askOnSurface(connector.options, chat, choice.id, async () => {
    await connector.options.message(chat, option.label, `discord:${choice.id}`, []);
    await reply(connector, {
      chat,
      channel: choice.channelId,
      asked: choice.id,
      ...(turn.messages.at(-1) ? { after: turn.messages.at(-1)?.id } : {}),
    });
  });
};

// The first allowed user is the bot's owner.
const ownerDm = ({ options }: Connector) => {
  const owner = options.allowedUsers[0];

  return owner ? options.gateway.openDm(owner) : undefined;
};

// A server channel gets a thread per run; a home channel that's a DM takes it directly.
const homeThread = async ({ options }: Connector, title: string) => {
  const home = options.homeChannel;

  if (!home) return undefined;

  return (await options.gateway.isDm(home))
    ? home
    : options.gateway.openThread(home, threadName(title));
};

const handle = async (connector: Connector, message: DiscordInbound) => {
  try {
    await route(connector, message);
  } catch (error) {
    const reason = error instanceof Error ? error.message : 'Something went wrong.';

    await connector.options.gateway
      .send(message.channelId, `Visor couldn't take that: ${reason}`)
      .catch(() => {
        /* Discord may also be unavailable for reporting the original failure. */
      });
  }
};

const handlers = (connector: Connector): DiscordHandlers => ({
  accepts: (authorId) => connector.allowed.has(authorId),
  message: (message) => void handle(connector, message),
  choice: (choice) => {
    void choose(connector, choice).catch(async () => {
      await connector.options.gateway
        .send(choice.channelId, "Visor couldn't take that answer. Reply with it instead.")
        .catch(() => {
          /* Discord may also be unavailable for reporting the rejected answer. */
        });
    });
  },
  connection: (connected) => {
    connector.status.connected = connected;
  },
});

// The reply task opens the channel once Discord is up, so a run during a reconnect still posts.
const openHome = async (connector: Connector, chat: string, { title, dm }: DiscordHome) => {
  const channel = dm ? await ownerDm(connector) : await homeThread(connector, title);

  if (channel) await link(connector, channel, chat);

  return channel;
};

/**
 * Posts a cron run's reply to the owner's DMs, or to the home channel. Connected, the thread
 * opens now, so it shows the run typing and push knows Discord has it; otherwise the reply
 * task opens it once Discord is back. `after` is a continued chat's last message before the run.
 */
const deliver = async (
  connector: Connector,
  chat: string,
  { title, dm, after }: DiscordHome & { after?: string },
) => {
  const channel = connector.status.connected
    ? await openHome(connector, chat, { title, dm }).catch(
        () =>
          /* The durable reply task retries opening the destination when Discord returns. */ undefined,
      )
    : undefined;

  return reply(connector, {
    chat,
    ...(channel ? { channel } : { home: { title, dm } }),
    ...(after ? { after } : {}),
  });
};

/** Sends Visor's words to the owner's DMs as part of `chat`, so a reply there carries it on. */
const notify = async (connector: Connector, chat: string, text: string) => {
  const channel = connector.status.connected ? await ownerDm(connector) : undefined;

  if (!channel) throw new Error('Discord isn’t connected to an allowed user.');

  for (const piece of chunks(discordMarkdown(text)))
    await connector.options.gateway.send(channel, piece);

  // Only once it's out, so a failed send leaves the DM with the chat it was talking to.
  await link(connector, channel, chat);
};

export const createDiscordConnector = (options: ConnectorOptions) => {
  const { gateway } = options;

  const connector: Connector = {
    options,
    allowed: new Set(options.allowedUsers),
    status: { connected: false, home: Boolean(options.homeChannel) },
    conversing: Promise.resolve(),
  };

  const { status } = connector;
  let closed = false;
  let stop = () => {};

  // A first connect that fails, like at boot before the network is up, tries again with backoff.
  // A rejected token won't get better by waiting, so that waits for Settings instead.
  const start = () => {
    const first = Promise.withResolvers<void>();

    const retryer = new AsyncRetryer(
      async () => {
        status.bot = await gateway.start(handlers(connector)).catch((error: unknown) => {
          throw closed || !aborted(error)
            ? error
            : new Error(gatewayAbort(error), { cause: error });
        });
        status.connected = true;
        delete status.error;
      },
      {
        baseWait: 15_000,
        maxWait: 5 * 60_000,
        maxAttempts: ({ store }) =>
          closed || rejectedToken(store.state.lastError) ? store.state.currentAttempt : Infinity,
        // Settling comes after the wait for a retry, so a failure answers as soon as it happens.
        onSettled: () => first.resolve(),
        onError: (error) => {
          status.error = error.message || 'Discord connection failed.';
          first.resolve();
        },
      },
    );

    stop = () => retryer.abort();
    void retryer.execute();

    return first.promise;
  };

  return {
    gateway,
    status: () => ({ ...status }),
    start,
    deliver: (chat: string, home: DiscordHome & { after?: string }) =>
      deliver(connector, chat, home),
    openHome: (chat: string, home: DiscordHome) => openHome(connector, chat, home),
    notify: (chat: string, text: string) => notify(connector, chat, text),
    /**
     * The chats DMs and threads talk to, which Discord notifies about while it's connected, less
     * those whose reply to the owner couldn't be posted.
     */
    chats: async (): Promise<ReadonlySet<string>> => {
      if (!status.connected) return new Set();

      const missed = undelivered(
        await readSurfaceReplies(options.harness(), options.root(), options.context),
      );

      return new Set(
        Object.values((await linkedChannels(connector)) ?? {}).filter((chat) => !missed.has(chat)),
      );
    },
    close: () => {
      closed = true;
      stop();

      return gateway.close();
    },
  };
};

export type DiscordConnector = ReturnType<typeof createDiscordConnector>;

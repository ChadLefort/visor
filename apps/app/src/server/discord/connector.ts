import { getLogger } from '@logtape/logtape';
import { AsyncRetryer } from '@tanstack/pacer/async-retryer';
import type { Ticket } from '@visor/shared/chats/ticket';
import type { ImageAttachment } from '@visor/shared/images/attachments';
import type { DiscordStatus } from '@visor/shared/integrations/discord';
import { voiceMessage } from '@visor/shared/speech/speech';
import type { VoiceClip } from '@visor/shared/speech/speech';

import { askOnSurface, readSurfaceReplies, undelivered } from '~/server/chats/surface-replies';
import { firstLine } from '~/server/chats/text';
import type { ChatTurn } from '~/server/chats/turn';
import { pendingQuestion } from '~/server/chats/turn-end';
import { ownerDoc } from '~/server/database/owner-doc';
import type { FeatureContext } from '~/server/runtime/feature-context';
import { startBackgroundTask } from '~/server/runtime/harness';
import { unlessGone } from '~/server/workflow/documents';

import { chunks, discordMarkdown } from './format';
import { TakenElsewhere } from './gateway';
import type {
  DiscordChoice,
  DiscordGateway,
  DiscordHandlers,
  DiscordInbound,
  DiscordStranger,
} from './gateway';
import { ANSWER_BUTTON, questionTag } from './reply-task';
import type { DiscordHome, DiscordReplyInput, DiscordReplyTask } from './reply-task';

const logger = getLogger(['visor', 'discord']);

const discordDoc = ownerDoc<{ channels: Record<string, string> }>('durable.discord', () => ({
  channels: {},
}));

export type DiscordSettings = {
  gateway: DiscordGateway;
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
  status: DiscordStatus;
  conversing: Promise<unknown>;
  owner?: Promise<string | undefined>;
  seen: Set<string>;
  declined: Map<string, number>;
};

const REMEMBERED = 500;

const forgetOldest = (kept: Set<string> | Map<string, number>) => {
  const [oldest] = kept.keys();

  if (oldest !== undefined && kept.size > REMEMBERED) kept.delete(oldest);
};

const firstSighting = ({ seen }: Connector, id: string) => {
  if (seen.has(id)) return false;

  seen.add(id);
  forgetOldest(seen);

  return true;
};

const linkedChannels = async ({ options }: Connector) => (await discordDoc.read(options))?.channels;

const chatFor = async (connector: Connector, channel: string) =>
  (await linkedChannels(connector))?.[channel];

const link = ({ options }: Connector, channel: string, chat: string | undefined) =>
  discordDoc.write(options, ({ channels }) => {
    if (chat) channels[channel] = chat;
    else delete channels[channel];
  });

const reply = ({ options }: Connector, input: DiscordReplyInput) =>
  options.root().commit(async (tx) => {
    await startBackgroundTask(tx, options.replyTask, input);
  }, options.context);

const NO_OWNER =
  "Discord didn't say who owns the bot, so Visor answers nobody there. Check the bot's application in the Discord developer portal.";

const OWNER_UNREAD =
  "Visor couldn't ask Discord who owns the bot, so it answers nobody there yet. It asks again with the next message.";

const readOwner = async (connector: Connector) => {
  const { options, status } = connector;

  try {
    const owner = await options.gateway.owner();

    if (owner) delete status.error;
    else {
      status.error = NO_OWNER;
      logger.warning(NO_OWNER);
    }

    return owner;
  } catch (error) {
    delete connector.owner;
    status.error = OWNER_UNREAD;
    logger.warning("Visor couldn't ask Discord who owns the bot: {error}", { error });

    return undefined;
  }
};

const ownerOf = (connector: Connector) => (connector.owner ??= readOwner(connector));

const isOwner = async (connector: Connector, author: string) => {
  if (author === (await ownerOf(connector))) return true;

  logger.info("Visor ignored Discord user {author}, who isn't the bot's owner.", { author });

  return false;
};

const continueChat = async (
  connector: Connector,
  chat: string,
  message: DiscordInbound,
  channel: string,
) => {
  const turn = await unlessGone(connector.options.readTurn(chat));

  if (!turn) return false;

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

const route = async (connector: Connector, inbound: DiscordInbound) => {
  const { gateway } = connector.options;

  if (!(await isOwner(connector, inbound.authorId))) return;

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

const choose = async (connector: Connector, choice: DiscordChoice) => {
  const [, chat, tag, index] = ANSWER_BUTTON.exec(choice.buttonId) ?? [];

  if (!chat || !(await isOwner(connector, choice.authorId))) return choice.ignore();

  const turn = await unlessGone(connector.options.readTurn(chat));

  const question = turn && pendingQuestion(turn.messages);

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

const ownerDm = async (connector: Connector) => {
  const owner = await ownerOf(connector);

  return owner ? connector.options.gateway.openDm(owner) : undefined;
};

const homeThread = async ({ options }: Connector, title: string) => {
  const home = options.homeChannel;

  if (!home) return undefined;

  return (await options.gateway.isDm(home))
    ? home
    : options.gateway.openThread(home, threadName(title));
};

const handle = async (connector: Connector, message: DiscordInbound) => {
  if (!firstSighting(connector, message.id)) return;

  try {
    await route(connector, message);
  } catch (error) {
    if (error instanceof TakenElsewhere) {
      logger.warning(
        'Discord message {message} was answered by another session of this bot first. Is its token set on another Visor too?',
        { message: message.id },
      );

      return;
    }

    const reason = error instanceof Error ? error.message : 'Something went wrong.';

    logger.warning("Visor couldn't take Discord message {message} in {channel}: {reason}", {
      message: message.id,
      channel: message.channelId,
      reason,
    });
    await connector.options.gateway
      .send(message.channelId, `Visor couldn't take that: ${reason}`)
      .catch(() => {
        /* Discord may also be unavailable for reporting the original failure. */
      });
  }
};

const STRANGER_REPLY = "Visor only responds to the Discord account it's connected to.";
const STRANGER_QUIET_MS = 60 * 60_000;

const decline = async (connector: Connector, message: DiscordStranger) => {
  if (!message.dm && !message.mentioned) return;

  const owner = await connector.owner;

  if (!owner || owner === message.authorId) return;

  const key = `${message.authorId}:${message.channelId}`;
  const now = Date.now();
  const told = connector.declined.get(key);

  if (told !== undefined && now - told < STRANGER_QUIET_MS) return;

  connector.declined.delete(key);
  connector.declined.set(key, now);
  forgetOldest(connector.declined);
  await connector.options.gateway.reply(message.channelId, message.id, STRANGER_REPLY);
};

const handlers = (connector: Connector): DiscordHandlers => ({
  accepts: (authorId) => isOwner(connector, authorId),
  message: (message) => void handle(connector, message),
  declined: (message) => {
    void decline(connector, message).catch((error: unknown) => {
      logger.warning(
        "Visor couldn't tell Discord user {author} it only answers its owner: {error}",
        {
          author: message.authorId,
          error,
        },
      );
    });
  },
  choice: (choice) => {
    void choose(connector, choice).catch(async () => {
      await choice.ignore().catch(() => undefined);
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

const openHome = async (connector: Connector, chat: string, { title, dm }: DiscordHome) => {
  const channel = dm ? await ownerDm(connector) : await homeThread(connector, title);

  if (channel) await link(connector, channel, chat);

  return channel;
};

const deliver = async (
  connector: Connector,
  chat: string,
  { title, dm, after }: DiscordHome & { after?: string },
) => {
  const channel = connector.status.connected
    ? await openHome(connector, chat, { title, dm }).catch(() => undefined)
    : undefined;

  return reply(connector, {
    chat,
    ...(channel ? { channel } : { home: { title, dm } }),
    ...(after ? { after } : {}),
  });
};

const notify = async (connector: Connector, chat: string, text: string) => {
  const channel = connector.status.connected ? await ownerDm(connector) : undefined;

  if (!channel) {
    throw new Error('Discord isn’t connected, or Visor doesn’t know who owns the bot to DM.');
  }

  for (const piece of chunks(discordMarkdown(text))) {
    await connector.options.gateway.send(channel, piece);
  }

  await link(connector, channel, chat);
};

export const createDiscordConnector = (options: ConnectorOptions) => {
  const { gateway } = options;

  const connector: Connector = {
    options,
    status: { connected: false, home: Boolean(options.homeChannel) },
    conversing: Promise.resolve(),
    seen: new Set(),
    declined: new Map(),
  };

  const { status } = connector;
  let closed = false;
  let stop = () => {};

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
        delete connector.owner;
        await ownerOf(connector);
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

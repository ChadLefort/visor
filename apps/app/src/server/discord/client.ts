import { basename } from 'node:path';

import { readBounded } from '@visor/shared/bounded-body';
import { ImageAttachmentSchema, MAX_IMAGES } from '@visor/shared/images/attachments';
import type { ImageAttachment } from '@visor/shared/images/attachments';
import {
  ActionRowBuilder,
  AttachmentBuilder,
  ButtonBuilder,
  ButtonStyle,
  ChannelType,
  Client,
  ComponentType,
  DiscordAPIError,
  Events,
  GatewayIntentBits,
  MessageFlags,
  Partials,
  RESTJSONErrorCodes,
  Team,
} from 'discord.js';
import type { ButtonInteraction, Message } from 'discord.js';
import * as z from 'zod';

import { readAccess } from '~/server/files/access';
import { accessTo } from '~/server/sandbox/rules';
import type { SandboxRule } from '~/server/sandbox/rules';
import type { Spoken } from '~/server/speech/speech';

import { TakenElsewhere } from './gateway';
import type {
  DiscordButton,
  DiscordChoice,
  DiscordGateway,
  DiscordHandlers,
  DiscordInbound,
  DiscordStranger,
} from './gateway';

/** Base64 grows a file by a third, and chat images stay under 2 MB encoded. */
const MAX_IMAGE_BYTES = 1_400_000;

const download = async (url: string, mimeType: ImageAttachment['mimeType']) => {
  const response = await fetch(url, { signal: AbortSignal.timeout(20_000) });

  if (!response.ok) throw new Error('Discord would not hand over an attached image.');

  const bytes = await readBounded(response.body, { limit: MAX_IMAGE_BYTES });

  return { mimeType, data: Buffer.from(bytes).toString('base64') };
};

/** Discord's upload limit for a bot in a server without boosts. */
const MAX_FILE_BYTES = 10 * 1024 * 1024;

const audioOf = async (message: Message) => {
  const audio = [...message.attachments.values()].find(
    ({ contentType, size }) => contentType?.startsWith('audio/') && size <= MAX_FILE_BYTES,
  );

  if (!audio) return undefined;

  const response = await fetch(audio.url, { signal: AbortSignal.timeout(20_000) });

  if (!response.ok) throw new Error('Discord would not hand over the voice message.');

  return readBounded(response.body, { limit: MAX_FILE_BYTES });
};

export const attachable = async (paths: string[], rules: readonly SandboxRule[]) => {
  const files = await Promise.all(
    paths.map(async (path) => {
      try {
        const bytes = await readAccess(path, MAX_FILE_BYTES, (target) => {
          if (accessTo(rules, target) === 'hidden') throw new Error('Private attachment.');
        });

        return [{ attachment: bytes, name: basename(path) }];
      } catch {
        return [];
      }
    }),
  );

  return files.flat();
};

/** Discord fits five buttons in a row. */
const buttonRows = (buttons: DiscordButton[]) =>
  Array.from({ length: Math.ceil(buttons.length / 5) }, (_, row) =>
    new ActionRowBuilder<ButtonBuilder>().addComponents(
      buttons
        .slice(row * 5, row * 5 + 5)
        .map(({ id, label }) =>
          new ButtonBuilder().setCustomId(id).setLabel(label).setStyle(ButtonStyle.Primary),
        ),
    ),
  );

const settledRows = (interaction: ButtonInteraction, chosen: boolean) =>
  interaction.message.components.flatMap((row) =>
    row.type === ComponentType.ActionRow
      ? [
          new ActionRowBuilder<ButtonBuilder>().addComponents(
            row.components.flatMap((component) =>
              component.type === ComponentType.Button
                ? [
                    ButtonBuilder.from(component)
                      .setDisabled(true)
                      .setStyle(
                        chosen && component.customId === interaction.customId
                          ? ButtonStyle.Success
                          : ButtonStyle.Secondary,
                      ),
                  ]
                : [],
            ),
          ),
        ]
      : [],
  );

const textChannel = async (client: Client, id: string) => {
  const channel = await client.channels.fetch(id);

  if (!channel?.isSendable() || !channel.isTextBased()) {
    throw new Error("Visor can't post in that Discord channel.");
  }

  return channel;
};

const strangerOf = (client: Client, message: Message): DiscordStranger => ({
  id: message.id,
  channelId: message.channelId,
  dm: message.channel.type === ChannelType.DM,
  authorId: message.author.id,
  mentioned: message.mentions.users.has(client.user?.id ?? ''),
});

const inbound = async (client: Client, message: Message): Promise<DiscordInbound> => {
  const self = client.user?.id ?? '';

  const images = [...message.attachments.values()]
    .flatMap(({ url, contentType, size }) =>
      z.validate(ImageAttachmentSchema.shape.mimeType, contentType) && size <= MAX_IMAGE_BYTES
        ? [{ url, mimeType: contentType }]
        : [],
    )
    .slice(0, MAX_IMAGES);

  const audio = await audioOf(message);

  return {
    ...strangerOf(client, message),
    thread: message.channel.isThread(),
    content: message.content.replaceAll(`<@${self}>`, '').replaceAll(`<@!${self}>`, '').trim(),
    images: await Promise.all(images.map(({ url, mimeType }) => download(url, mimeType))),
    ...(audio ? { audio } : {}),
  };
};

const failedDownload = async (client: Client, message: Message, error: unknown) => {
  if (
    message.channel.type !== ChannelType.DM &&
    !message.mentions.users.has(client.user?.id ?? '')
  ) {
    return;
  }

  const reason = error instanceof Error ? error.message : 'Something went wrong.';

  try {
    await (
      await textChannel(client, message.channelId)
    ).send({ content: `Visor couldn't take that: ${reason}`, allowedMentions: { parse: [] } });
  } catch {
    // Nowhere left to say it.
  }
};

const choiceOf = (interaction: ButtonInteraction): DiscordChoice => ({
  id: interaction.id,
  channelId: interaction.channelId,
  authorId: interaction.user.id,
  buttonId: interaction.customId,
  settle: async (chosen) => {
    await interaction.update({ components: settledRows(interaction, chosen) });
  },
  ignore: async () => {
    await interaction.deferUpdate();
  },
});

const start = (client: Client, token: string, handlers: DiscordHandlers) =>
  new Promise<string>((resolve, reject) => {
    // A failed start takes its listeners with it, so a retry doesn't answer every message twice.
    const fail = (error: unknown) => {
      clearTimeout(timeout);
      client.removeAllListeners();
      void client.destroy();
      reject(error);
    };

    // Saving Settings waits on this, so an unreachable Discord fails instead of hanging.
    const timeout = setTimeout(() => fail(new Error('Discord did not answer in time.')), 30_000);

    client.once(Events.ClientReady, (ready) => {
      clearTimeout(timeout);
      resolve(ready.user.tag);
    });
    client.on(Events.MessageCreate, (message) => {
      if (message.author.bot) return;

      void handlers.accepts(message.author.id).then(async (accepted) => {
        if (!accepted) return handlers.declined(strangerOf(client, message));

        await inbound(client, message).then(handlers.message, (error: unknown) =>
          failedDownload(client, message, error),
        );
      });
    });
    // An ordinary drop reconnects on its own, so replies wait for it instead of failing.
    client.on(Events.ShardReconnecting, () => handlers.connection(false));
    client.on(Events.ShardDisconnect, () => handlers.connection(false));
    client.on(Events.Invalidated, () => handlers.connection(false));
    client.on(Events.ShardReady, () => handlers.connection(true));
    client.on(Events.ShardResume, () => handlers.connection(true));
    client.on(Events.InteractionCreate, (interaction) => {
      if (interaction.isButton()) handlers.choice(choiceOf(interaction));
    });
    client.login(token).catch(fail);
  });

const send = async (
  client: Client,
  channelId: string,
  text: string,
  buttons: DiscordButton[],
  files: Awaited<ReturnType<typeof attachable>>,
) => {
  if (!text && !files.length) return;

  // Replies never ping anyone, whatever the model writes.
  await (
    await textChannel(client, channelId)
  ).send({
    ...(text ? { content: text } : {}),
    components: buttonRows(buttons),
    files,
    allowedMentions: { parse: [] },
  });
};

const sendVoice = async (
  client: Client,
  channelId: string,
  { audio, seconds, waveform }: Spoken,
) => {
  const file = new AttachmentBuilder(Buffer.from(audio), {
    name: 'voice-message.ogg',
    duration: seconds,
    waveform,
  });

  await (
    await textChannel(client, channelId)
  ).send({ files: [file], flags: MessageFlags.IsVoiceMessage });
};

const openThread = async (client: Client, channelId: string, name: string, messageId?: string) => {
  const channel = await client.channels.fetch(channelId);

  if (channel?.type !== ChannelType.GuildText) {
    throw new Error('Visor can only open threads in server text channels.');
  }

  if (messageId) {
    const message = await channel.messages.fetch(messageId);

    const thread = await message.startThread({ name }).catch((error: unknown) => {
      throw error instanceof DiscordAPIError &&
        error.code === RESTJSONErrorCodes.ThreadAlreadyCreatedForMessage
        ? new TakenElsewhere()
        : error;
    });

    return thread.id;
  }

  return (await channel.threads.create({ name })).id;
};

export const createDiscordClient = (
  token: string,
  rules: readonly SandboxRule[] = [],
): DiscordGateway => {
  const client = new Client({
    intents: [
      GatewayIntentBits.Guilds,
      GatewayIntentBits.GuildMessages,
      GatewayIntentBits.MessageContent,
      GatewayIntentBits.DirectMessages,
    ],
    // DM channels aren't cached, so their messages arrive as partials.
    partials: [Partials.Channel],
  });

  return {
    start: (handlers) => start(client, token, handlers),
    owner: async () => {
      const owner = (await client.application?.fetch())?.owner;

      return (owner instanceof Team ? owner.ownerId : owner?.id) ?? undefined;
    },
    send: async (channelId, text, buttons = [], paths = []) =>
      send(client, channelId, text, buttons, await attachable(paths, rules)),
    sendVoice: (channelId, voice) => sendVoice(client, channelId, voice),
    reply: async (channelId, messageId, text) => {
      await (
        await textChannel(client, channelId)
      ).send({
        content: text,
        reply: { messageReference: messageId, failIfNotExists: false },
        allowedMentions: { parse: [], repliedUser: false },
      });
    },
    react: async (channelId, messageId, emoji, on) => {
      const message = await (await textChannel(client, channelId)).messages.fetch(messageId);

      if (on) await message.react(emoji);
      else if (client.user) await message.reactions.resolve(emoji)?.users.remove(client.user.id);
    },
    typing: async (channelId) => {
      await (await textChannel(client, channelId)).sendTyping();
    },
    openThread: (channelId, name, messageId) => openThread(client, channelId, name, messageId),
    isDm: async (channelId) => (await client.channels.fetch(channelId))?.type === ChannelType.DM,
    openDm: async (userId) => (await (await client.users.fetch(userId)).createDM()).id,
    close: async () => {
      await client.destroy();
    },
  };
};

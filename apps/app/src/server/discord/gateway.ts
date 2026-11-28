import type { ImageAttachment } from '@visor/shared/images/attachments';

import type { Spoken } from '~/server/speech/speech';

/** One message someone sent where the bot can see it. */
export type DiscordInbound = {
  id: string;
  channelId: string;
  dm: boolean;
  thread: boolean;
  authorId: string;
  /** The text without the bot's mention. */
  content: string;
  mentioned: boolean;
  images: ImageAttachment[];
  /** A voice message or audio file, for Whisper to turn into text. */
  audio?: Uint8Array;
};

export type DiscordButton = { id: string; label: string };

/** A button someone pressed on one of the bot's messages. */
export type DiscordChoice = {
  id: string;
  channelId: string;
  authorId: string;
  buttonId: string;
  /** Disables the message's buttons, marking the pressed one; stale ones all just turn off. */
  settle: (chosen: boolean) => Promise<void>;
  /** Acknowledges the press without changing anything, for someone who isn't allowed. */
  ignore: () => Promise<void>;
};

export type DiscordHandlers = {
  /** Whether a user may reach Visor; nothing someone else attaches is downloaded. */
  accepts: (authorId: string) => boolean;
  message: (message: DiscordInbound) => void;
  choice: (choice: DiscordChoice) => void;
  /** Discord dropped or regained the connection after it was ready. */
  connection: (connected: boolean) => void;
};

/** Discord as the connector sees it; tests swap in a fake. */
export type DiscordGateway = {
  /** Connects and returns the bot's own name once ready. */
  start: (handlers: DiscordHandlers) => Promise<string>;
  /** `files` are local paths; ones that are missing or too big for Discord are left off. */
  send: (
    channelId: string,
    text: string,
    buttons?: DiscordButton[],
    files?: string[],
  ) => Promise<void>;
  /** Posts a voice message, the way Discord shows one recorded in the app. */
  sendVoice: (channelId: string, voice: Spoken) => Promise<void>;
  typing: (channelId: string) => Promise<void>;
  react: (channelId: string, messageId: string, emoji: string, on: boolean) => Promise<void>;
  /** Opens a thread on a message, or a standalone one when there's no message. */
  openThread: (channelId: string, name: string, messageId?: string) => Promise<string>;
  /** Whether a channel is a DM, where threads don't exist. */
  isDm: (channelId: string) => Promise<boolean>;
  /** The DM channel with a user, opened if it's new. */
  openDm: (userId: string) => Promise<string>;
  close: () => Promise<void>;
};

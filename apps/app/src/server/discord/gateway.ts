import type { ImageAttachment } from '@visor/shared/images/attachments';

import type { Spoken } from '~/server/speech/speech';

export type DiscordInbound = {
  id: string;
  channelId: string;
  dm: boolean;
  thread: boolean;
  authorId: string;
  content: string;
  mentioned: boolean;
  images: ImageAttachment[];
  /** A voice message or audio file, for Whisper to turn into text. */
  audio?: Uint8Array;
};

export type DiscordButton = { id: string; label: string };

export type DiscordChoice = {
  id: string;
  channelId: string;
  authorId: string;
  buttonId: string;
  settle: (chosen: boolean) => Promise<void>;
  /** Acknowledges the press without changing anything, for someone who isn't allowed. */
  ignore: () => Promise<void>;
};

export type DiscordHandlers = {
  accepts: (authorId: string) => boolean;
  message: (message: DiscordInbound) => void;
  choice: (choice: DiscordChoice) => void;
  connection: (connected: boolean) => void;
};

export type DiscordGateway = {
  start: (handlers: DiscordHandlers) => Promise<string>;
  /** `files` are local paths; ones that are missing or too big for Discord are left off. */
  send: (
    channelId: string,
    text: string,
    buttons?: DiscordButton[],
    files?: string[],
  ) => Promise<void>;
  sendVoice: (channelId: string, voice: Spoken) => Promise<void>;
  typing: (channelId: string) => Promise<void>;
  react: (channelId: string, messageId: string, emoji: string, on: boolean) => Promise<void>;
  openThread: (channelId: string, name: string, messageId?: string) => Promise<string>;
  /** Whether a channel is a DM, where threads don't exist. */
  isDm: (channelId: string) => Promise<boolean>;
  openDm: (userId: string) => Promise<string>;
  close: () => Promise<void>;
};

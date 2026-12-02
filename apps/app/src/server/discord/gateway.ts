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
  audio?: Uint8Array;
};

export class TakenElsewhere extends Error {
  constructor() {
    super('Another session of this Discord bot already answered that message.');
  }
}

export type DiscordStranger = Pick<
  DiscordInbound,
  'id' | 'channelId' | 'authorId' | 'dm' | 'mentioned'
>;

export type DiscordButton = { id: string; label: string };

export type DiscordChoice = {
  id: string;
  channelId: string;
  authorId: string;
  buttonId: string;
  settle: (chosen: boolean) => Promise<void>;
  ignore: () => Promise<void>;
};

export type DiscordHandlers = {
  accepts: (authorId: string) => Promise<boolean>;
  message: (message: DiscordInbound) => void;
  declined: (message: DiscordStranger) => void;
  choice: (choice: DiscordChoice) => void;
  connection: (connected: boolean) => void;
};

export type DiscordGateway = {
  start: (handlers: DiscordHandlers) => Promise<string>;
  owner: () => Promise<string | undefined>;
  /** `files` are local paths; ones that are missing or too big for Discord are left off. */
  send: (
    channelId: string,
    text: string,
    buttons?: DiscordButton[],
    files?: string[],
  ) => Promise<void>;
  sendVoice: (channelId: string, voice: Spoken) => Promise<void>;
  reply: (channelId: string, messageId: string, text: string) => Promise<void>;
  typing: (channelId: string) => Promise<void>;
  react: (channelId: string, messageId: string, emoji: string, on: boolean) => Promise<void>;
  openThread: (channelId: string, name: string, messageId?: string) => Promise<string>;
  isDm: (channelId: string) => Promise<boolean>;
  openDm: (userId: string) => Promise<string>;
  close: () => Promise<void>;
};

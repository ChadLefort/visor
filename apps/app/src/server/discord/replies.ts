import { type ChatTurnReader, waitForIdleChat } from '~/server/chats/read-turn';
import { recordReplied } from '~/server/chats/surface-replies';
import { createDiscordReplyTask } from '~/server/discord/reply-task';
import { type createDiscordService } from '~/server/discord/service';
import type { FeatureContext } from '~/server/runtime/feature-context';
import { speakable } from '~/server/speech/speakable';
import { type Speech } from '~/server/speech/speech';
import type { Engine } from '~/server/workflow/engine';

export const createDiscordReplies = ({
  discord,
  speech,
  readTurn,
  engine,
  store,
}: {
  discord: () => ReturnType<typeof createDiscordService>;
  engine: () => Engine;
  speech: Pick<Speech, 'status' | 'speak'>;
  readTurn: ChatTurnReader;
  /** Where whether a reply reached the owner is kept. */
  store: Pick<FeatureContext, 'root' | 'context'>;
}) =>
  createDiscordReplyTask({
    gateway: () => discord().gateway(),
    readTurn,
    waitForIdle: (...wait) => waitForIdleChat(engine(), ...wait),
    openHome: (chat, home) => discord().openHome(chat, home),
    speak: async (markdown) =>
      (await speech.status()).speaking ? speech.speak(speakable(markdown), 'ogg') : undefined,
    replied: (chat, asked, sent) => recordReplied(store, chat, asked, sent),
  });

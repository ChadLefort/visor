import type { ChatTurnReader, IdleChatWait } from '~/server/chats/read-turn';
import { recordReplied } from '~/server/chats/surface-replies';
import { createDiscordReplyTask } from '~/server/discord/reply-task';
import type { createDiscordService } from '~/server/discord/service';
import type { FeatureContext } from '~/server/runtime/feature-context';
import { speakable } from '~/server/speech/speakable';
import type { Speech } from '~/server/speech/speech';

export const createDiscordReplies = ({
  discord,
  speech,
  readTurn,
  waitForIdle,
  store,
}: {
  discord: () => ReturnType<typeof createDiscordService>;
  speech: Pick<Speech, 'status' | 'speak'>;
  readTurn: ChatTurnReader;
  waitForIdle: IdleChatWait;
  store: Pick<FeatureContext, 'root' | 'context'>;
}) =>
  createDiscordReplyTask({
    gateway: () => discord().gateway(),
    readTurn,
    waitForIdle,
    openHome: (chat, home) => discord().openHome(chat, home),
    speak: async (markdown) =>
      (await speech.status()).speaking ? speech.speak(speakable(markdown), 'ogg') : undefined,
    replied: (chat, asked, sent) => recordReplied(store, chat, asked, sent),
  });

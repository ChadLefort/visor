import type { ChatTurnReader, IdleChatWait } from '~/server/chats/read-turn';
import { recordReplied } from '~/server/chats/surface-replies';
import { createDiscordReplyTask } from '~/server/discord/reply-task';
import type { createDiscordService } from '~/server/discord/service';
import type { Confinement } from '~/server/files/confinement';
import type { FeatureContext } from '~/server/runtime/feature-context';
import { speakable } from '~/server/speech/speakable';
import type { Speech } from '~/server/speech/speech';
import type { VmVisors } from '~/server/vm-visors/service';
import { readOwnedItem } from '~/server/workflow/documents';
import type { Engine } from '~/server/workflow/engine';

export const createDiscordReplies = ({
  discord,
  speech,
  readTurn,
  waitForIdle,
  inVms,
  store,
  confinement,
}: {
  discord: () => ReturnType<typeof createDiscordService>;
  speech: Pick<Speech, 'status' | 'speak'>;
  readTurn: ChatTurnReader;
  waitForIdle: IdleChatWait;
  inVms: () => Pick<VmVisors, 'holds' | 'finishedTurn' | 'waitForIdle'>;
  store: FeatureContext & { engine: () => Pick<Engine, 'conversationFor'> };
  confinement: Confinement;
}) =>
  createDiscordReplyTask({
    gateway: () => discord().gateway(),
    readTurn: async (chat) =>
      (await inVms().holds(chat)) ? inVms().finishedTurn(chat) : readTurn(chat),
    waitForIdle: async (chat, ms, context) =>
      ((await inVms().holds(chat)) ? inVms().waitForIdle : waitForIdle)(chat, ms, context),
    openHome: (chat, home) => discord().openHome(chat, home),
    speak: async (markdown) =>
      (await speech.status()).speaking ? speech.speak(speakable(markdown), 'ogg') : undefined,
    replied: (chat, asked, sent) => recordReplied(store, chat, asked, sent),
    reach: async (chat) => {
      if (await inVms().holds(chat)) return () => 'That file is in a VM.';

      const { id } = await store.engine().conversationFor(chat);

      return confinement((await readOwnedItem(store.harness(), id, store.context)).item);
    },
  });

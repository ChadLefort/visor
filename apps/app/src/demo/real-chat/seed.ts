import { fauxAssistantMessage } from '@earendil-works/pi-ai/providers/faux';
import type { EntryDraft } from '@earendil-works/pi-durable';

import type { Application } from '~/server/runtime/application';

import { writeLiveShots } from '../heavy-chat/history';
import { demoTurns, seedChatHistory } from '../long-chat';
import { readRealChat, REAL_CHAT_END, realChatTitle } from './export-format';

export const seedRealChat = async (app: Application, repository: string, directory: string) => {
  const { name, entries } = await readRealChat(directory);

  await writeLiveShots(repository);

  return seedChatHistory(app, { content: realChatTitle(name), folder: repository }, [
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- The schema checks an entry's shape, and pi-durable has none for the messages it stored itself.
    ...(entries as EntryDraft[]),
    ...demoTurns([fauxAssistantMessage(REAL_CHAT_END)]),
  ]);
};

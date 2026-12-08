import { join } from 'node:path';

import { fauxAssistantMessage } from '@earendil-works/pi-ai/providers/faux';

import type { Application } from '~/server/runtime/application';

import { writeLiveShots } from '../heavy-chat/history';
import { demoTurns, seedChatHistory } from '../long-chat';
import { generateChat } from './generate';
import { SHAPED_CHATS } from './scenarios';
import { ChatShapeSchema } from './shape';

export const readChatShape = async (name: string) =>
  ChatShapeSchema.parse(await Bun.file(join(import.meta.dir, `${name}.shape.json`)).json());

export const seedShapedChats = async (app: Application, repository: string) => {
  await writeLiveShots(repository);

  const keys: Record<string, string> = {};

  for (const [name, scenario] of Object.entries(SHAPED_CHATS)) {
    const shape = await readChatShape(name);
    const started = Date.now() - shape.entries.length * 15_000;

    keys[name] = await seedChatHistory(app, { content: scenario.title, folder: repository }, [
      ...generateChat(shape, scenario, started),
      ...demoTurns([fauxAssistantMessage(scenario.end)]),
    ]);
  }

  return keys;
};

import { afterEach, expect, test } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { BACKGROUND_CONTEXT } from '@earendil-works/chord/context';
import { fauxAssistantMessage } from '@earendil-works/pi-ai/providers/faux';
import { MemoryStorage } from '@earendil-works/pi-durable/storage/memory';

import {
  createFixtureModels,
  FIXTURE_OWNER,
  openFixtureApplication,
  settleChat,
} from '~/server/runtime/application.fixture';
import { loadConfig } from '~/server/runtime/config.fixture';

import { createChatSearch } from './search';

const cleanups: (() => Promise<void>)[] = [];

afterEach(async () => {
  for (const cleanup of cleanups.splice(0).reverse()) await cleanup();
});

const searchOver = async (content: string) => {
  const root = await mkdtemp(join(tmpdir(), 'visor-search-'));
  const { options, faux } = createFixtureModels();

  faux.setResponses([fauxAssistantMessage('Noted.')]);

  const app = await openFixtureApplication({
    config: { ...loadConfig({}), database: join(root, 'state.sqlite') },
    storage: new MemoryStorage(),
    modelOptions: options,
  });

  cleanups.push(async () => {
    await app.close();
    await rm(root, { recursive: true, force: true });
  });

  const { key } = await app.chats.createChat({ content, mode: 'folder' }, FIXTURE_OWNER);

  await settleChat(app, key);

  const search = createChatSearch(
    () => app.harness,
    () => app.root,
  );

  return async (query: string) =>
    (await search(query, app.root.id, BACKGROUND_CONTEXT))[0]?.snippet ?? '';
};

const FILLER = 'The floor stays and the coat rack goes. '.repeat(20);

test('a result shows each place its words come up, not only the first', async () => {
  const search = await searchOver(
    `We need paint for the hallway. ${FILLER}In the end the paint we took was Sage 14. ${FILLER}`,
  );

  const found = await search('hallway paint');

  expect(found).toContain('We need paint for the hallway');
  expect(found).toContain('Sage 14');
  expect(found.length).toBeLessThan(1000);
});

test('the rarest word decides what is shown when another is everywhere', async () => {
  const search = await searchOver(`${FILLER}The boiler code is 4417. ${FILLER}`);

  expect(await search('the boiler')).toContain('4417');
});

import { afterEach, expect, test } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { createModels } from '@earendil-works/pi-ai/models';
import { fauxAssistantMessage, fauxProvider } from '@earendil-works/pi-ai/providers/faux';
import { MemoryStorage } from '@earendil-works/pi-durable';

import { openFixtureApplication, settleChat } from '~/server/runtime/application.fixture';
import { loadConfig } from '~/server/runtime/config.fixture';

const OWNER = { id: 'owner', username: 'owner', name: 'Owner' };
const cleanup: (() => Promise<void>)[] = [];

afterEach(async () => {
  for (const close of cleanup.splice(0).reverse()) await close();
});

// DeepSeek, which Visor no longer offers to sign in to, set up in Pi already.
const deepseek = () => {
  const faux = fauxProvider({ provider: 'deepseek', models: [{ id: 'deepseek-chat' }] });

  faux.setResponses([fauxAssistantMessage('Answered on DeepSeek.')]);

  const models = createModels();

  models.setProvider(faux.provider);

  return {
    createRuntime: async () =>
      Object.assign(models, { registerNativeProvider: models.setProvider.bind(models) }),
    readGlobalSettings: () => ({ defaultProvider: 'deepseek', defaultModel: 'deepseek-chat' }),
  };
};

test("a provider Visor doesn't offer still lists its models and runs chats", async () => {
  const root = await mkdtemp(join(tmpdir(), 'visor-unoffered-'));

  const app = await openFixtureApplication({
    config: { ...loadConfig({}), database: join(root, 'state.sqlite') },
    storage: new MemoryStorage(),
    modelOptions: deepseek(),
  });

  cleanup.push(async () => {
    await app.close();
    await rm(root, { recursive: true, force: true });
  });

  const { models } = await app.models.availableModels();

  expect(models.map(({ provider, id }) => `${provider}/${id}`)).toContain('deepseek/deepseek-chat');

  const chat = await app.chats.createChat({ content: 'Hello.', mode: 'folder' }, OWNER);

  await settleChat(app, chat.key);

  const snapshot = await app.conversations.snapshot(chat.key);

  expect(snapshot.agent.model.provider).toBe('deepseek');
  expect(JSON.stringify(snapshot)).toContain('Answered on DeepSeek.');
});

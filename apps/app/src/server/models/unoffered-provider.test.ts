import { afterEach, expect, test } from 'bun:test';

import { createModels } from '@earendil-works/pi-ai/models';
import { fauxAssistantMessage, fauxProvider } from '@earendil-works/pi-ai/providers/faux';

import { settleChat } from '~/server/runtime/application.fixture';
import { openTemporaryApplication } from '~/server/runtime/temporary-application.fixture';

const OWNER = { id: 'owner', username: 'owner', name: 'Owner' };
const cleanup: (() => Promise<void>)[] = [];

afterEach(async () => {
  for (const close of cleanup.splice(0).reverse()) await close();
});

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
  const { app, close } = await openTemporaryApplication({
    config: { jiraProjects: {} },
    modelOptions: deepseek(),
  });

  cleanup.push(close);

  const { models } = await app.models.availableModels();

  expect(models.map(({ provider, id }) => `${provider}/${id}`)).toContain('deepseek/deepseek-chat');

  const chat = await app.chats.createChat({ content: 'Hello.', mode: 'folder' }, OWNER);

  await settleChat(app, chat.key);

  const snapshot = await app.conversations.snapshot(chat.key);

  expect(snapshot.agent.model.provider).toBe('deepseek');
  expect(JSON.stringify(snapshot)).toContain('Answered on DeepSeek.');
});

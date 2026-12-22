import { afterEach, expect, test } from 'bun:test';

import { openChat } from '../app/chat-driver.fixture';
import { conversationFixture, dashboardFixture } from '../backend/conversation.fixture';

let chat: Awaited<ReturnType<typeof openChat>> | undefined;

afterEach(async () => {
  await chat?.close();
  chat = undefined;
});

const { model } = conversationFixture().agent;

test('says why the model is unavailable, and picking it again has it tried again', async () => {
  chat = await openChat(
    conversationFixture(),
    { '/api/tickets/chat-1/models': { models: [model], workspace: { path: null, branch: null } } },
    dashboardFixture({
      modelAvailability: {
        fallbacks: [],
        marks: [
          {
            provider: model.provider,
            modelId: model.id,
            kind: 'refused',
            reason: 'Claude refused it (plan)',
            since: '2026-12-01T00:00:00Z',
          },
        ],
      },
    }),
  );

  const { click, enter, sees, posted, sent } = chat;

  await sees('Claude Opus 5.6 is unavailable: Claude refused it (plan).');
  await click('high');
  await sees('low');
  await chat.press('ESCAPE');
  await click('Claude Opus 5.6 ▾');
  await sees('Unavailable');
  await enter();

  expect(await posted('/api/models/retry')).toEqual({
    provider: model.provider,
    modelId: model.id,
  });
  expect(await sent('settings')).toMatchObject({ modelId: model.id });
});

const NAMES = ['GPT-6 Astra', 'GPT-6 Lumen', 'GPT-6 Orbit'];

const openModels = async (vim: boolean) => {
  const models = NAMES.map((name) => ({ ...model, provider: 'openai-codex', id: name, name }));

  chat = await openChat(
    conversationFixture(),
    { '/api/tickets/chat-1/models': { models, workspace: { path: null, branch: null } } },
    dashboardFixture({ vim }),
  );

  await chat.click('Claude Opus 5.6 ▾');
  await chat.sees('GPT-6 Orbit');

  return chat;
};

test('a list opens for Vim keys, / searches it, and Escape goes back to the list', async () => {
  const { press, searchFor, enter, gone, sees, sentAll } = await openModels(true);

  await press('G');
  await press('k');
  await enter();
  await sentAll('settings', 1);

  await chat?.click('Claude Opus 5.6 ▾');
  await sees('GPT-6 Orbit');
  await searchFor('orbit');
  await gone('GPT-6 Lumen');
  await press('ESCAPE');
  await press('j');
  await enter();

  expect(await sentAll('settings', 2)).toMatchObject([
    { modelId: 'GPT-6 Lumen' },
    { modelId: 'GPT-6 Orbit' },
  ]);
});

test('with Vim keys off, a list opens ready to type, and Escape closes it at once', async () => {
  const { press, type, gone } = await openModels(false);

  await type('orbit');
  await gone('GPT-6 Lumen');
  await press('ESCAPE');
  await gone('GPT-6 Orbit');
});

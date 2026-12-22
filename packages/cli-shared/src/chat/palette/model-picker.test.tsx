import { afterEach, expect, test } from 'bun:test';

import { conversationFixture, dashboardFixture } from '../backend/conversation.fixture';
import { openChat } from '../screen/chat-driver.fixture';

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

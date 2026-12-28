import { expect, test } from 'bun:test';

import { openShell } from '@visor/cli-shared/app/shell-driver.fixture';
import { API_PATHS } from '@visor/shared/api/api-paths';

import { screensFixture } from '../app/screens.fixture';
import { fixtureBackend } from '../backend/backend.fixture';
import { conversationFixture, dashboardFixture } from '../backend/conversation.fixture';

test('a new chat opens on the model it was asked for', async () => {
  const { model } = conversationFixture().agent;
  const asked = { ...model, id: 'claude-sonnet-5-6', name: 'Claude Sonnet 5.6' };

  const backend = fixtureBackend({
    [API_PATHS.availableModels]: {
      models: [model, asked],
      workspace: { path: null, branch: null },
    },
    [API_PATHS.chatAgent]: {
      settings: { provider: model.provider, modelId: model.id, thinkingLevel: 'low' },
    },
  });

  backend.show('/api/events', dashboardFixture());

  const shell = await openShell({
    definition: screensFixture,
    chats: backend.chats,
    initialView: {
      name: 'chat',
      about: { agent: { provider: asked.provider, modelId: asked.id, thinkingLevel: 'high' } },
    },
  });

  try {
    await shell.sees('Sonnet 5.6');
    expect(await shell.frame()).not.toContain('Opus 5.6');
  } finally {
    await shell.leave();
    await backend.close();
  }
});

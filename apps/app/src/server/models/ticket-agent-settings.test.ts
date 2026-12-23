import { expect, test } from 'bun:test';

import { createModels } from '@earendil-works/pi-ai/models';
import { fauxProvider } from '@earendil-works/pi-ai/providers/faux';

import type { ApplicationModelState } from './application-models';
import { chosenAgentSettings } from './ticket-agent-settings';

const signedOut = () => {
  const models = createModels();

  models.setProvider(fauxProvider({ provider: 'fixture', models: [{ id: 'known' }] }).provider);

  return {
    models,
    initialize: async () => {},
    availableModels: async () => [],
  } as unknown as ApplicationModelState;
};

test.each([
  ['a model whose provider needs a sign-in', 'fixture', 'known', "isn't signed in"],
  ['a model its provider does not have', 'fixture', 'made-up', "isn't available"],
  ['a provider this instance does not have', 'nobody', 'known', "isn't available"],
])('%s says so', async (_name, provider, modelId, problem) => {
  await expect(chosenAgentSettings(signedOut(), { provider, modelId })).rejects.toThrow(
    `${provider}/${modelId} ${problem} on this instance.`,
  );
});

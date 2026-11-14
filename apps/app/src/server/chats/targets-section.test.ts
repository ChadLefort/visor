import { expect, test } from 'bun:test';

import { BACKGROUND_CONTEXT } from '@earendil-works/chord/context';
import type { PromptInput } from '@earendil-works/pi-durable';

import { targetsSection } from './targets-section';

// Enough models that the list runs past its cap, as on an instance signed in to OpenAI.
const models = Array.from({ length: 60 }, (_, index) => ({
  model: `openai/gpt-5.${index}`,
  name: `GPT-5.${index}`,
  thinkingLevels: ['off' as const, 'medium' as const],
}));

const render = (model?: { provider: string; modelId: string }) =>
  targetsSection(async () => ({
    instances: [{ name: 'MacBook', online: true }],
    models: [...models, { model: 'openai/gpt-6-luna', name: 'GPT-6 Luna', thinkingLevels: [] }],
  })).render(
    { agent: { ...(model ? { model } : {}) } } as unknown as PromptInput,
    BACKGROUND_CONTEXT,
  );

test("the conversation's own model leads the list, so the cap never hides it", async () => {
  const text = await render({ provider: 'openai', modelId: 'gpt-6-luna' });

  expect(text).toContain('This conversation runs on openai/gpt-6-luna.');
  expect(text).toContain('thinking levels: openai/gpt-6-luna GPT-6 Luna []; openai/gpt-5.0');
  expect(text).toMatch(/and \d+ more not listed here, which work too\.$/);
});

test('without a model of its own, the list keeps its order', async () => {
  const text = await render();

  expect(text).not.toContain('This conversation runs on');
  expect(text).not.toContain('gpt-6-luna');
});

import { expect, test } from 'bun:test';

import { BACKGROUND_CONTEXT } from '@earendil-works/chord/context';
import type { PromptInput } from '@earendil-works/pi-durable';

import { ItemDoc } from '~/server/workflow/documents';

import { targetsSection } from './targets-section';
import type { TargetInstance } from './targets-section';

// Enough models that the list runs past its cap, as on an instance signed in to OpenAI.
const models = Array.from({ length: 60 }, (_, index) => ({
  model: `openai/gpt-5.${index}`,
  name: `GPT-5.${index}`,
  thinkingLevels: ['off' as const, 'medium' as const],
}));

const read = (sourceRepo?: string) => ({
  snapshot: async (doc: unknown) =>
    doc === ItemDoc
      ? { item: { key: 'chat-1', ...(sourceRepo ? { sourceRepo } : {}) } }
      : undefined,
});

const render = (
  model?: { provider: string; modelId: string },
  instances: TargetInstance[] = [{ name: 'MacBook', online: true }],
  asked: (string | undefined)[] = [],
  sourceRepo?: string,
) =>
  targetsSection(async (project) => {
    asked.push(project);

    return {
      instances,
      models: [...models, { model: 'openai/gpt-6-luna', name: 'GPT-6 Luna', thinkingLevels: [] }],
    };
  }).render(
    {
      agent: model ? { model } : {},
      read: read(sourceRepo),
      conversationId: 'chat',
    } as unknown as PromptInput,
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

test("the agent sees each linked instance's reach, this repository and how busy it is", async () => {
  const asked: (string | undefined)[] = [];

  const text = await render(
    undefined,
    [
      { name: 'Tower', online: true, repository: 'has', canClone: false, running: 2 },
      { name: 'Studio', online: true, repository: 'missing', canClone: true, running: 0 },
      { name: 'Attic', online: true, repository: 'missing', canClone: false },
      { name: 'Laptop', online: false, repository: 'unknown', canClone: false },
    ],
    asked,
    '/fixture/site',
  );

  expect(asked).toEqual(['/fixture/site']);
  expect(text).toContain(
    "Linked Visor instances, for start_chat's and run's instance: Tower (online, has this repository, 2 running); Studio (online, can clone this repository, 0 running); Attic (online, doesn't have this repository); Laptop (offline).",
  );
});

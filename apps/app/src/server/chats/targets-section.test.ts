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
  vms: string[] = [],
) =>
  targetsSection(async (project) => {
    asked.push(project);

    return {
      instances,
      vms,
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

test('the agent sees the VMs it can start a chat in, also with nothing linked', async () => {
  const text = await render(undefined, [], [], undefined, ['shop VM', 'site VM on Tower']);

  expect(text).toStartWith(
    'VMs, for hand_off\'s and run\'s instance: "shop VM"; "site VM on Tower".',
  );
  expect(text).not.toContain('Linked Visor instances');
});

test("the agent sees each linked instance's reach, this repository and how busy it is", async () => {
  const asked: (string | undefined)[] = [];

  const text = await render(
    undefined,
    [
      { name: 'Tower', online: true, repository: 'has', canClone: false, busy: true },
      { name: 'Studio', online: true, repository: 'missing', canClone: true, busy: false },
      { name: 'Attic', online: true, repository: 'missing', canClone: false },
      { name: 'Laptop', online: false, repository: 'unknown', canClone: false },
    ],
    asked,
    '/fixture/site',
  );

  expect(asked).toEqual(['/fixture/site']);
  expect(text).toContain(
    "Linked Visor instances, for hand_off's and run's instance: Tower (online, has this repository, busy); Studio (online, can clone this repository, idle); Attic (online, doesn't have this repository); Laptop (offline).",
  );
});

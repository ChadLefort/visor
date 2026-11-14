import { expect, test } from 'bun:test';

import type { ModelProvider } from '@visor/shared/setup';

import { implicitModel } from './providers';

const provider = (id: string, configured: boolean, defaultModel?: string): ModelProvider => ({
  id,
  name: id,
  apiKey: true,
  configured,
  ...(defaultModel ? { defaultModel } : {}),
});

const anthropic = provider('anthropic', false);
const copilot = provider('github-copilot', true, 'gpt-6.1-sol');
const openai = provider('openai', true, 'gpt-6.1-sol');

test('the default model follows the first sign-in, and leaves one that works or came from elsewhere', () => {
  // Nothing chosen yet: the first provider signed in, on its model.
  expect(implicitModel({}, { providers: [anthropic, copilot] })).toEqual({
    provider: 'github-copilot',
    model: 'gpt-6.1-sol',
  });

  // Claude was the default but isn't signed in.
  expect(
    implicitModel(
      { provider: 'anthropic', model: 'claude-opus-5-5' },
      { providers: [anthropic, copilot] },
    ),
  ).toEqual({ provider: 'github-copilot', model: 'gpt-6.1-sol' });

  // A signed-in default stays, even on a model setup wouldn't pick.
  expect(
    implicitModel(
      { provider: 'github-copilot', model: 'claude-sonnet-5-5' },
      { providers: [anthropic, copilot] },
    ),
  ).toEqual({});

  // An extension's model, like Claude Code's, isn't setup's to replace.
  expect(
    implicitModel({ provider: 'claude-code', model: 'claude-opus-5-5' }, { providers: [copilot] }),
  ).toEqual({});

  // A key from the environment runs its models without a sign-in, so one of those stays too.
  const fromEnvironment = provider('openai', false, 'gpt-6.1-sol');

  expect(implicitModel({}, { providers: [anthropic, fromEnvironment] })).toEqual({
    provider: 'openai',
    model: 'gpt-6.1-sol',
  });
  expect(
    implicitModel(
      { provider: 'openai', model: 'gpt-6-astra' },
      { providers: [copilot, fromEnvironment] },
    ),
  ).toEqual({});

  // With no sign-in there's nothing to pick.
  expect(implicitModel({}, { providers: [anthropic] })).toEqual({});
  expect(implicitModel({})).toEqual({});
});

test("the Pi terminal app's default comes before the first sign-in", () => {
  const piDefault = { provider: 'openai', model: 'gpt-6-astra', thinkingLevel: 'low' as const };

  expect(implicitModel({}, { providers: [copilot, openai], piDefault })).toEqual(piDefault);

  // One chosen here, and signed in, still stays.
  expect(
    implicitModel(
      { provider: 'github-copilot', model: 'gpt-6.1-sol' },
      { providers: [copilot, openai], piDefault },
    ),
  ).toEqual({});
});

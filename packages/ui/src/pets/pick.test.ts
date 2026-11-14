import { expect, test } from 'bun:test';

import { pacingPet, petFor } from './pick';

test('Claude gets Clawd, OpenAI and Codex the Codex buddy, Copilot its pilot, others none', () => {
  expect(petFor('anthropic', 'chat-1')?.family).toBe('claude');
  expect(petFor('claude-code', 'chat-1')?.family).toBe('claude');
  expect(petFor('openai-codex', 'chat-1')?.family).toBe('codex');
  expect(petFor('openai', 'chat-1')?.family).toBe('codex');
  expect(petFor('github-copilot', 'chat-1')?.family).toBe('copilot');
  expect(petFor('google', 'chat-1')).toBeUndefined();
  expect(petFor(undefined, 'chat-1')).toBeUndefined();
});

test('a conversation keeps its pet, and different ones get a mix', () => {
  expect(petFor('anthropic', 'PROJ-5311')).toEqual(petFor('anthropic', 'PROJ-5311'));

  const picked = new Set(
    Array.from({ length: 40 }, (_, index) => petFor('anthropic', `chat-${index}`)?.variant),
  );

  // More than half of Clawd's eight poses.
  expect(picked.size).toBeGreaterThan(4);
});

test("the pet that paces while a model thinks is its family's walker", () => {
  expect(pacingPet('anthropic')).toEqual({ family: 'claude', variant: 'walking' });
  expect(pacingPet('openai-codex')).toEqual({ family: 'codex', variant: 'walking' });
  // Copilot has the one pose, so it flies the same line.
  expect(pacingPet('github-copilot')).toEqual({ family: 'copilot', variant: 'flying' });
  expect(pacingPet('google')).toBeUndefined();
  expect(pacingPet(undefined)).toBeUndefined();
});

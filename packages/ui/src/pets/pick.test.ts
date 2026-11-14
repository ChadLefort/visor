import { expect, test } from 'bun:test';

import { moodPet, petFor } from './pick';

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

test("a thinking model's pet thinks its family's own way, and a waiting one paces", () => {
  expect(moodPet('anthropic', 'thinking')).toEqual({ family: 'claude', variant: 'thinking' });
  expect(moodPet('openai-codex', 'thinking')).toEqual({ family: 'codex', variant: 'thinking' });
  expect(moodPet('anthropic', 'waiting')).toEqual({ family: 'claude', variant: 'walking' });
  expect(moodPet('openai', 'waiting')).toEqual({ family: 'codex', variant: 'walking' });
  // Copilot has the one pose, whatever it's doing.
  expect(moodPet('github-copilot', 'thinking')).toEqual({ family: 'copilot', variant: 'flying' });
  expect(moodPet('google', 'thinking')).toBeUndefined();
});

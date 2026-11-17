import { expect, test } from 'bun:test';

import { councilSummary } from './council-summary';

const opus = { provider: 'anthropic', modelId: 'opus' };

test('counts copies, says what it does, and names each model once', () => {
  expect(
    councilSummary('global', {
      lineup: {
        mode: 'review',
        digest: true,
        workers: [
          { id: 'w1', count: 2, model: { ...opus, thinkingLevel: 'high' } },
          { id: 'w2', count: 1, model: { provider: 'openai-codex', modelId: 'gpt-6-sol' } },
        ],
        reviewers: [{ id: 'r1', count: 1, model: opus }],
      },
    }),
  ).toBe(
    'Council for all projects · 3 workers · 1 reviewer · Review only · anthropic/opus · openai-codex/gpt-6-sol',
  );
  expect(
    councilSummary('project', {
      lineup: {
        mode: 'changes',
        digest: false,
        workers: [{ id: 'w1', count: 1 }],
        reviewers: [{ id: 'r1', count: 2 }],
      },
    }),
  ).toBe('Project council · 1 worker · 2 reviewers · Makes changes');
});

test('a council with a mistake says only where it is', () => {
  expect(councilSummary('project', undefined)).toBe('Project council');
});

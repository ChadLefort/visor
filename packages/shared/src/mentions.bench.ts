import { type MentionSources, messageIntent } from './mentions';
import type { ModelOption } from './types';

const model = (provider: string, id: string, name: string): ModelOption => ({
  provider,
  id,
  name,
  contextWindow: 200_000,
  thinkingLevels: ['off', 'low', 'medium', 'high'],
});

// A picker's worth of models, linked instances, subagents and attached files.
const sources: MentionSources = {
  instances: [
    { name: 'Tower', url: 'https://tower.example.test', color: '#4ec9b0', icon: 'server' },
    { name: 'iMac', url: 'https://mac.example.test' },
    { name: 'Legion Go', url: 'https://legion.example.test' },
  ],
  models: Array.from({ length: 30 }, (_, index) =>
    model(index % 2 ? 'openai' : 'anthropic', `model-${index}`, `Model ${index}`),
  ),
  agents: Array.from({ length: 4 }, (_, index) => ({
    id: String(index + 1),
    stage: 'research',
    role: 'reviewer',
    assignment: 'Review the pricing card change.',
    status: 'reported',
  })),
  definitions: [
    { name: 'reviewer', description: 'Reviews a diff for bugs.', source: 'global' },
    { name: 'researcher', description: 'Reads the code and reports.', source: 'project' },
  ],
  files: ['src/pricing/Card.tsx', 'src/pricing/card.css', 'docs/pricing.md'],
};

const text =
  '@anthropic/model-4:high look at @src/pricing/Card.tsx and @src/pricing/card.css, then ask @agent:2 what it found. Compare with @openai/model-7 and keep @docs/pricing.md in mind; email chell@example.test if stuck.';

export const benchmarks: Record<string, () => unknown> = {
  'mentions: message intent': () => messageIntent(text, sources, 'medium'),
};

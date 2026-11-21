import { expect, it } from 'bun:test';

import { sharesProviderIcon } from './BrandIcons';

it('knows which providers look the same in a list', () => {
  expect(sharesProviderIcon('openai', 'openai-codex')).toBe(true);
  expect(sharesProviderIcon('anthropic', 'claude-code')).toBe(false);
  expect(sharesProviderIcon('anthropic', 'openai')).toBe(false);
});

it('gives each provider setup can sign in to its own mark, unless it has no logo', () => {
  const marked = [
    'anthropic',
    'openai',
    'github-copilot',
    'meta',
    'openrouter',
    'xai',
    'kimi-coding',
    'moonshotai',
    'deepseek',
    'minimax',
    'fireworks',
    'vercel-ai-gateway',
    'baseten',
    'opencode-go',
    'command-code',
    'zai',
  ];

  for (const [index, first] of marked.entries())
    for (const second of marked.slice(index + 1))
      expect(sharesProviderIcon(first, second)).toBe(false);

  expect(sharesProviderIcon('radius', 'made-up')).toBe(true);
});

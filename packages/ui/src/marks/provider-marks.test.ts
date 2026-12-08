import { expect, it } from 'bun:test';

import { hasProviderMark, sharesProviderIcon } from './provider-marks';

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
    'fireworks',
    'vercel-ai-gateway',
    'opencode-go',
  ];

  for (const [index, first] of marked.entries()) {
    expect(hasProviderMark(first)).toBe(true);

    for (const second of marked.slice(index + 1)) {
      expect(sharesProviderIcon(first, second)).toBe(false);
    }
  }

  expect(hasProviderMark('radius')).toBe(false);
  expect(sharesProviderIcon('radius', 'made-up')).toBe(true);
});

import { expect, test } from 'bun:test';

import { earlySummaryStart } from './early-start';

const model = (id: string, contextWindow: number, priceStep?: number, name = id) => {
  const price = { input: 1, output: 1, cacheRead: 1, cacheWrite: 1 };

  return {
    id,
    name,
    contextWindow,
    cost: {
      ...price,
      ...(priceStep ? { tiers: [{ ...price, inputTokensAbove: priceStep }] } : {}),
    },
  };
};

const PLAN = false;
const PER_TOKEN = true;

test.each([
  ['Claude on a plan', model('claude-opus-5-6', 1_000_000), PLAN, 367_232],
  ['Claude per token', model('claude-opus-5-6', 1_000_000), PER_TOKEN, 367_232],
  ['Claude on Bedrock', model('us.anthropic.claude-opus-5-6', 1_000_000), PER_TOKEN, 367_232],
  ['Claude on OpenRouter', model('anthropic/claude-opus-5.6', 1_000_000), PER_TOKEN, 367_232],
  [
    "Claude Code's default",
    model('default', 1_000_000, undefined, 'Default (Claude Opus 5.6)'),
    PLAN,
    367_232,
  ],
  ['a low price step', model('claude-haiku-5-5', 1_000_000, 100_000), PER_TOKEN, 367_232],
  ['Claude with a price step', model('claude-fixture', 1_000_000, 200_000), PER_TOKEN, 167_232],
  ['Claude with a small window', model('claude-fixture', 200_000), PER_TOKEN, undefined],
  ['GPT per token', model('gpt-6.2-sol', 1_050_000, 272_000), PER_TOKEN, 239_232],
  ['GPT on a plan', model('gpt-6.2-sol', 500_000, 272_000), PLAN, undefined],
  ['a window ending at its step', model('gpt-6.2-sol', 272_000, 272_000), PER_TOKEN, undefined],
  ['Gemini Pro', model('gemini-3.1-pro-preview', 1_048_576, 200_000), PER_TOKEN, 167_232],
  ['Grok', model('grok-4.7', 500_000, 200_000), PER_TOKEN, 167_232],
  ['one flat price', model('deepseek-fixture', 1_000_000), PER_TOKEN, undefined],
  ['a small window', model('small-fixture', 200_000), PER_TOKEN, undefined],
])('%s', (_name, summarized, billedPerToken, start) => {
  expect(earlySummaryStart(summarized, billedPerToken)).toBe(start);
});

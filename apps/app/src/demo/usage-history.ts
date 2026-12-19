import { BACKGROUND_CONTEXT } from '@earendil-works/chord/context';
import { fauxAssistantMessage, fauxText } from '@earendil-works/pi-ai/providers/faux';

import type { Application } from '~/server/runtime/application';
import { BoardDoc } from '~/server/workflow/documents';
import { AgentsDoc } from '~/server/workflow/subagents/documents';

const DAY_MS = 86_400_000;

const HISTORY_DAYS = 180;

const CHATS_WITH_HISTORY = 8;

type Model = { provider: string; model: string; dollarsPerMillion: number; weight: number };

const MODELS: Model[] = [
  { provider: 'anthropic', model: 'claude-opus-5-5', dollarsPerMillion: 2.1, weight: 5 },
  { provider: 'anthropic', model: 'claude-sonnet-5-5', dollarsPerMillion: 1.2, weight: 3 },
  { provider: 'anthropic', model: 'claude-haiku-5-5', dollarsPerMillion: 0.4, weight: 1 },
  { provider: 'openai-codex', model: 'gpt-5.5-codex', dollarsPerMillion: 1.4, weight: 3 },
  { provider: 'openai-codex', model: 'gpt-5.5-mini', dollarsPerMillion: 0.3, weight: 1 },
  { provider: 'ollama', model: 'qwen3-coder:30b', dollarsPerMillion: 0, weight: 1 },
];

const random = (seed: number) => {
  let state = seed;

  return () => {
    state = (state * 1_103_515_245 + 12_345) % 2_147_483_648;

    return state / 2_147_483_648;
  };
};

const usageOf = (tokens: number, model: Model, next: () => number) => {
  const cacheRead = Math.round(tokens * (0.75 + next() * 0.2));
  const cacheWrite = Math.round(tokens * 0.04);
  const output = Math.round(tokens * 0.05);
  const input = Math.max(0, tokens - cacheRead - cacheWrite - output);
  const cost = (tokens / 1_000_000) * model.dollarsPerMillion;

  return {
    input,
    output,
    cacheRead,
    cacheWrite,
    totalTokens: tokens,
    cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: cost },
  };
};

const responsesOf = (chat: number, now: number) => {
  const next = random(chat + 1);
  const favored = MODELS.filter((_, index) => (index + chat) % 3 !== 0);

  return Array.from({ length: HISTORY_DAYS }, (_, back) => {
    const at = now - back * DAY_MS - Math.round(next() * 8 * 3_600_000);
    const weekend = [0, 6].includes(new Date(at).getDay());
    const lately = 1 + (HISTORY_DAYS - back) / HISTORY_DAYS;

    if (next() < (weekend ? 0.75 : 0.3)) return [];

    return favored.flatMap((model) => {
      if (next() > model.weight / 5) return [];

      const tokens = Math.round((0.05 + next() * 0.3) * lately * 1_000_000 * model.weight);
      const message = fauxAssistantMessage([fauxText('Done.')], { timestamp: at });

      return [
        {
          ...message,
          provider: model.provider,
          model: model.model,
          usage: usageOf(tokens, model, next),
        },
      ];
    });
  }).flat();
};

export const seedUsageHistory = async (app: Application, now = Date.now()) => {
  const board = await app.harness.snapshot(BoardDoc, app.root.id, BACKGROUND_CONTEXT);
  const chats = Object.values(board?.tickets ?? {}).slice(0, CHATS_WITH_HISTORY);

  for (const [index, chat] of chats.entries()) {
    await app.harness.commit(async (tx) => {
      const helper = await tx.createConversation({ ownership: { kind: 'ownerless' } });

      for (const response of responsesOf(index, now)) {
        await tx.appendEntry(helper.id, { kind: 'demo.usage', model: [response] });
      }

      const agents = await tx.doc(AgentsDoc, chat);

      agents.retired = [...(agents.retired ?? []), helper.id];
    }, BACKGROUND_CONTEXT);
  }
};

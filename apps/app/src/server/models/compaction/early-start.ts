import type { Api, Model } from '@earendil-works/pi-ai';
import { DEFAULT_COMPACTION_POLICY } from '@earendil-works/pi-durable';

// oxlint-disable-next-line visor/comments -- Claude Code's default window for Claude models that take 1M, from https://code.claude.com/docs/en/model-config.md
const CLAUDE_WINDOW = 400_000;

// oxlint-disable-next-line visor/comments -- Claude Haiku 5.5 gets dearer at 100k on Anthropic's price list, and summarizing that soon would forget too much
const LOWEST_PRICE_STEP = 200_000;

type SummarizedModel = Pick<Model<Api>, 'id' | 'name' | 'contextWindow' | 'cost'>;

// oxlint-disable-next-line visor/comments -- pi-claude-code lists Claude Code's own default as `default`, so only its name says which model it is
const isClaude = ({ id, name }: SummarizedModel) => /claude/i.test(`${id} ${name}`);

// oxlint-disable-next-line visor/comments -- a plan costs no more past a price step, and undefined leaves the model on Pi Durable's own start near its full window
export const earlySummaryStart = (model: SummarizedModel, billedPerToken: boolean) => {
  const priceSteps = billedPerToken
    ? (model.cost.tiers ?? [])
        .map(({ inputTokensAbove }) => inputTokensAbove)
        .filter((step) => step >= LOWEST_PRICE_STEP)
    : [];

  const window = Math.min(
    model.contextWindow,
    ...priceSteps,
    ...(isClaude(model) ? [CLAUDE_WINDOW] : []),
  );

  return window < model.contextWindow
    ? window - DEFAULT_COMPACTION_POLICY.backgroundTokens
    : undefined;
};

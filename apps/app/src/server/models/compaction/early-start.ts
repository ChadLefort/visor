import type { Api, Model } from '@earendil-works/pi-ai';
import { DEFAULT_COMPACTION_POLICY } from '@earendil-works/pi-durable';

// oxlint-disable-next-line visor/comments -- https://code.claude.com/docs/en/model-config.md
// Claude Code's own default window for Claude models that take 1M.
const CLAUDE_WINDOW = 400_000;

// oxlint-disable-next-line visor/comments -- Anthropic's price list
// Claude Haiku 5.5 gets dearer at 100k, and summarizing that soon would forget too much.
const LOWEST_PRICE_STEP = 200_000;

type SummarizedModel = Pick<Model<Api>, 'id' | 'name' | 'contextWindow' | 'cost'>;

// oxlint-disable-next-line visor/comments -- pi-claude-code's model list
// Claude Code's own default is listed as `default`, so only its name says which model it is.
const isClaude = ({ id, name }: SummarizedModel) => /claude/i.test(`${id} ${name}`);

// oxlint-disable-next-line visor/comments -- how providers bill, and what Pi Durable does without a start
/**
 * How many tokens a chat holds when its background summary starts, or undefined to leave the model
 * on Pi Durable's own start near its full window. A plan costs no more past a price step.
 */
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

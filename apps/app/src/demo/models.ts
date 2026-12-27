import { createModels } from '@earendil-works/pi-ai/models';
import { fauxProvider } from '@earendil-works/pi-ai/providers/faux';
import type {
  FauxModelDefinition,
  FauxResponseFactory,
} from '@earendil-works/pi-ai/providers/faux';
import { usageAccountsPath, usageResetLabel } from '@visor/shared/models/provider-usage';
import type { ProviderUsageAccount } from '@visor/shared/models/provider-usage';
import { VM_PROVIDER } from '@visor/shared/vms/vm-models';

import type { ApplicationModelsOptions } from '~/server/models/model-runtime';
import { homeDirectory } from '~/server/runtime/home';

import { steady } from './steady-pace';

const IMAGES: FauxModelDefinition['input'] = ['text', 'image'];

export const DEMO_MODEL = 'claude-opus-5-6';

export type ProviderModels = { provider: string; models: FauxModelDefinition[] };

const CLAUDE_MODELS: FauxModelDefinition[] = [
  {
    id: DEMO_MODEL,
    name: 'Claude Opus 5.6',
    reasoning: true,
    input: IMAGES,
    contextWindow: 1_000_000,
  },
  {
    id: 'claude-sonnet-5-6',
    name: 'Claude Sonnet 5.6',
    reasoning: true,
    input: IMAGES,
    contextWindow: 1_000_000,
  },
  {
    id: 'claude-haiku-5-5',
    name: 'Claude Haiku 5.5',
    reasoning: true,
    input: IMAGES,
    contextWindow: 200_000,
    cost: { input: 1, output: 5, cacheRead: 0.1, cacheWrite: 1.25 },
  },
];

const PROVIDERS: ProviderModels[] = [
  { provider: 'anthropic', models: CLAUDE_MODELS },
  {
    provider: 'openai-codex',
    models: [
      { id: 'gpt-6.3-astra', name: 'GPT-6.3 Astra', reasoning: true, contextWindow: 272_000 },
      {
        id: 'gpt-6-luna',
        name: 'GPT-6 Luna',
        reasoning: true,
        contextWindow: 272_000,
        cost: { input: 0.5, output: 3, cacheRead: 0.05, cacheWrite: 0 },
      },
    ],
  },
  {
    provider: 'ollama',
    models: [{ id: 'qwen3-coder:30b', name: 'Qwen3 Coder 30B', contextWindow: 128_000 }],
  },
];

export const GPT_SOL: ProviderModels = {
  provider: 'openai-codex',
  models: [{ id: 'gpt-6.2-sol', name: 'GPT-6.2 Sol', reasoning: true, contextWindow: 272_000 }],
};

export const VM_MODELS: ProviderModels = { provider: VM_PROVIDER, models: CLAUDE_MODELS };

const resetIn = (startedAt: number, minutes: number) =>
  usageResetLabel(new Date(startedAt + minutes * 60_000));

const account = (
  label: ProviderUsageAccount['label'],
  limits: [string, number, number, number][],
  credentialSource: ProviderUsageAccount['credentialSource'],
  startedAt: number,
): ProviderUsageAccount => ({
  label,
  credentialSource,
  status: 'success',
  observedAt: new Date().toISOString(),
  cacheAgeMs: 0,
  stale: false,
  limits: limits.map(([limitLabel, windowMinutes, percentage, resetMinutes]) => ({
    label: limitLabel,
    kind: 'window',
    windowMinutes,
    percentage,
    percentageMeaning: 'used',
    resetLabel: resetIn(startedAt, resetMinutes),
    resetAt: new Date(startedAt + resetMinutes * 60_000).toISOString(),
  })),
});

const demoCodex = (startedAt: number) => ({
  ...account(
    'Codex',
    [
      ['5-hour limit', 300, 12, 241],
      ['Weekly limit', 10_080, 23, 5 * 24 * 60],
    ],
    'pi',
    startedAt,
  ),
  banked: { count: 2, expiresLabel: resetIn(startedAt, 14 * 24 * 60) },
});

const demoUsage = (): NonNullable<ApplicationModelsOptions['providerUsage']>['transport'] => {
  const startedAt = Date.now();

  return async (request) => {
    if (request.family === 'anthropic') {
      const anthropic = account(
        'Anthropic',
        [
          ['5-hour limit', 300, 38, 137],
          ['Weekly limit', 10_080, 41, 3 * 24 * 60],
        ],
        'pi-oauth',
        startedAt,
      );

      // Paid monthly credits, which providers report without a reset time.
      return {
        ...anthropic,
        limits: [
          ...anthropic.limits,
          {
            label: 'Extra usage',
            kind: 'extra',
            percentage: 24,
            percentageMeaning: 'used',
            resetLabel: null,
            resetAt: null,
          },
        ],
      };
    }

    if (request.family === 'claude-code') {
      return account(
        'Claude Code',
        [
          ['5-hour limit', 300, 42, 165],
          ['Weekly limit', 10_080, 64, 4 * 24 * 60],
        ],
        'claude-code',
        startedAt,
      );
    }

    if (request.family === 'openai-codex') return demoCodex(startedAt);

    return null;
  };
};

type FauxProvider = ReturnType<typeof fauxProvider>['provider'];

const steadyProvider = (provider: FauxProvider, tokensPerSecond: number): FauxProvider => ({
  ...provider,
  stream: (model, context, asked) =>
    steady(provider.stream(model, context, asked), tokensPerSecond, asked?.signal),
  streamSimple: (model, context, asked) =>
    steady(provider.streamSimple(model, context, asked), tokensPerSecond, asked?.signal),
});

export const createDemoModels = (
  respond: FauxResponseFactory,
  tokensPerSecond?: number,
  added: ProviderModels[] = [],
) => {
  const pace = tokensPerSecond ?? 400;
  const steadily = tokensPerSecond !== undefined && tokensPerSecond !== Infinity;
  const models = createModels();
  const listed = [...PROVIDERS, ...added];

  for (const provider of new Set(listed.map((item) => item.provider))) {
    const faux = fauxProvider({
      provider,
      models: listed.filter((item) => item.provider === provider).flatMap((item) => item.models),
      tokensPerSecond: steadily ? undefined : pace,
    });

    // Each reply queues the next when it runs, but a call takes its reply before then, so a few
    // wait ready for chats that ask at once.
    const endless: FauxResponseFactory = (...args) => {
      faux.appendResponses([endless]);

      return respond(...args);
    };

    faux.setResponses(Array.from({ length: 8 }, () => endless));
    models.setProvider(steadily ? steadyProvider(faux.provider, tokensPerSecond) : faux.provider);
  }

  const options: ApplicationModelsOptions = {
    createRuntime: async () =>
      Object.assign(models, { registerNativeProvider: models.setProvider.bind(models) }),
    readGlobalSettings: () => ({
      defaultProvider: 'anthropic',
      defaultModel: DEMO_MODEL,
      defaultThinkingLevel: 'medium',
    }),
    providerUsage: { transport: demoUsage(), ttlMs: 30_000 },
    // No Copilot seat to find, so choosing whose pool Copilot's usage comes from never runs gh.
    usageAccounts: {
      file: usageAccountsPath(process.env, homeDirectory()),
      github: async () => new Response(null, { status: 404 }),
    },
  };

  return options;
};

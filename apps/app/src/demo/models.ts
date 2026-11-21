import { createModels } from '@earendil-works/pi-ai/models';
import {
  type FauxModelDefinition,
  fauxProvider,
  type FauxResponseFactory,
} from '@earendil-works/pi-ai/providers/faux';
import type { ProviderUsageAccount } from '@visor/shared/models/provider-usage';

import type { ApplicationModelsOptions } from '@/server/models/model-runtime';

const IMAGES: FauxModelDefinition['input'] = ['text', 'image'];

/** The scripted model the demo starts on, whichever provider signs in. */
export const DEMO_MODEL = 'claude-opus-5-5';

// Scripted stand-ins named like real models, so the picker, thinking levels and limits look real.
const PROVIDERS: { provider: string; models: FauxModelDefinition[] }[] = [
  {
    provider: 'anthropic',
    models: [
      {
        id: DEMO_MODEL,
        name: 'Claude Opus 5.5',
        reasoning: true,
        input: IMAGES,
        contextWindow: 1_000_000,
      },
      {
        id: 'claude-sonnet-5-5',
        name: 'Claude Sonnet 5.5',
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
      },
    ],
  },
  {
    provider: 'openai-codex',
    models: [
      { id: 'gpt-5.5-codex', name: 'GPT-5.5 Codex', reasoning: true, contextWindow: 400_000 },
      { id: 'gpt-5.5-mini', name: 'GPT-5.5 mini', reasoning: true, contextWindow: 400_000 },
    ],
  },
  {
    provider: 'ollama',
    models: [{ id: 'qwen3-coder:30b', name: 'Qwen3 Coder 30B', contextWindow: 128_000 }],
  },
];

// The usage adapter reports resets as "MM-DD h:mm AM".
const resetIn = (minutes: number) => {
  const date = new Date(Date.now() + minutes * 60_000);
  const pad = (value: number) => String(value).padStart(2, '0');
  const hour = date.getHours() % 12 || 12;

  return `${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${hour}:${pad(date.getMinutes())} ${date.getHours() < 12 ? 'AM' : 'PM'}`;
};

const account = (
  label: ProviderUsageAccount['label'],
  limits: [string, number, number][],
  credentialSource: ProviderUsageAccount['credentialSource'],
): ProviderUsageAccount => ({
  label,
  credentialSource,
  status: 'success',
  observedAt: new Date().toISOString(),
  cacheAgeMs: 0,
  stale: false,
  limits: limits.map(([limitLabel, percentage, resetMinutes]) => ({
    label: limitLabel,
    percentage,
    percentageMeaning: 'used',
    resetLabel: resetIn(resetMinutes),
    resetAt: null,
  })),
});

const demoCodex = (drift: number) => ({
  ...account(
    'Codex',
    [
      ['5-hour limit', 12 + drift, 241],
      ['Weekly limit', 23, 5 * 24 * 60],
    ],
    'pi',
  ),
  banked: { count: 2, expiresLabel: resetIn(14 * 24 * 60) },
});

// Made-up usage windows in visor's format that drift upward over the session.
const demoUsage = (): NonNullable<ApplicationModelsOptions['providerUsage']>['transport'] => {
  const started = Date.now();

  return async (request) => {
    const drift = Math.min(20, (Date.now() - started) / 60_000);

    if (request.family === 'anthropic') {
      const anthropic = account(
        'Anthropic',
        [
          ['5-hour limit', 38 + drift, 137],
          ['Weekly limit', 87 + drift / 8, 3 * 24 * 60],
        ],
        'pi-oauth',
      );

      // Paid monthly credits, which providers report without a reset time.
      return {
        ...anthropic,
        limits: [
          ...anthropic.limits,
          {
            label: 'Extra usage',
            percentage: 49.4,
            percentageMeaning: 'used',
            resetLabel: null,
            resetAt: null,
          },
        ],
      };
    }

    if (request.family === 'openai-codex') return demoCodex(drift);

    return null;
  };
};

export const createDemoModels = (respond: FauxResponseFactory, tokensPerSecond = 400) => {
  const models = createModels();

  for (const definition of PROVIDERS) {
    const faux = fauxProvider({ ...definition, tokensPerSecond });

    // Each reply queues the next when it runs, but a call takes its reply before then, so a few
    // wait ready for chats that ask at once.
    const endless: FauxResponseFactory = (...args) => {
      faux.appendResponses([endless]);

      return respond(...args);
    };

    faux.setResponses(Array.from({ length: 8 }, () => endless));
    models.setProvider(faux.provider);
  }

  const options: ApplicationModelsOptions = {
    createRuntime: async () =>
      Object.assign(models, { registerNativeProvider: models.setProvider.bind(models) }),
    readGlobalSettings: () => ({ defaultProvider: 'anthropic', defaultModel: DEMO_MODEL }),
    providerUsage: { transport: demoUsage(), ttlMs: 30_000 },
  };

  return options;
};

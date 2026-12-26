import type { ModelOption } from '@visor/shared/models/model-options';
import { PROVIDER_USAGE_LABELS as NAMES } from '@visor/shared/models/provider-usage';
import type {
  LoginMethod,
  ModelLogin,
  ModelLoginState,
  ModelProvider,
  PermissionCheck,
} from '@visor/shared/setup/setup';

import type { SetupOptions } from '~/server/setup/setup';
import type { ToolRunner } from '~/server/setup/tool-check';

import { DEMO_MODEL } from './models';

const FINISH_MS = 4000;

const SEEDED = ['anthropic', 'github-copilot'];

// oxlint-disable-next-line visor/comments -- mirrors the steps of Pi's Anthropic OAuth in pi-ai
// Pi's Anthropic sign-in asks how first. Its browser login can end on the redirect to the Mac by
// itself, while a copied code has to be pasted.
const ANTHROPIC_METHODS: ModelLoginState['prompt'] = {
  type: 'select',
  message: 'Select Anthropic login method:',
  options: [
    { id: 'browser', label: 'Browser login (default)' },
    { id: 'copy_code', label: 'Copy code login (headless)' },
  ],
};

const ANTHROPIC_STEPS: Record<string, { prompt: ModelLoginState['prompt']; callsBack: boolean }> = {
  browser: {
    callsBack: true,
    prompt: {
      type: 'manual_code',
      message:
        'Complete login in your browser, or paste the authorization code / redirect URL here:',
      placeholder: 'http://localhost:53692/callback',
    },
  },
  copy_code: {
    callsBack: false,
    prompt: {
      type: 'manual_code',
      message: 'Paste the code Anthropic shows after you sign in:',
      placeholder: 'code#state',
    },
  },
};

const PROVIDERS: Omit<ModelProvider, 'configured'>[] = [
  { id: 'claude-code', name: NAMES['claude-code'], signIn: 'Claude Code', apiKey: false },
  { id: 'anthropic', name: NAMES.anthropic, signIn: 'Anthropic (Claude Pro/Max)', apiKey: true },
  { id: 'openai', name: NAMES.openai, signIn: 'Sign in with ChatGPT', apiKey: true },
  {
    id: 'openai-codex',
    name: NAMES['openai-codex'],
    signIn: 'OpenAI (ChatGPT Plus/Pro)',
    apiKey: false,
  },
  {
    id: 'github-copilot',
    name: NAMES['github-copilot'],
    signIn: 'GitHub Copilot',
    apiKey: true,
  },
  {
    id: 'antigravity',
    name: NAMES['antigravity'],
    signIn: 'Sign in with Google',
    apiKey: true,
  },
  { id: 'fireworks', name: NAMES.fireworks, apiKey: true },
  { id: 'openrouter', name: NAMES.openrouter, signIn: 'OpenRouter', apiKey: true },
  { id: 'codex-images', name: 'ChatGPT images', signIn: 'Image generation', apiKey: false },
];

const DEMO_MODELS: ModelOption[] = [
  ['anthropic', DEMO_MODEL, 'Claude Opus 5.6'],
  ['anthropic', 'claude-sonnet-5-6', 'Claude Sonnet 5.6'],
  ['openai', 'gpt-6.2-sol', 'GPT-6.2 Sol'],
  ['github-copilot', 'gpt-6.2-sol', 'GPT-6.2 Sol'],
  ['github-copilot', 'claude-sonnet-5-6', 'Claude Sonnet 5.6'],
  ['antigravity', 'gemini-3.8-flash', 'Gemini 3.8 Flash'],
].map(([provider, id, name]) => ({
  provider: provider ?? '',
  id: id ?? '',
  name: name ?? '',
  contextWindow: 200_000,
  thinkingLevels: ['off', 'low', 'medium', 'high'],
}));

const waiting = (provider: string, method: LoginMethod, siteOrigin: string): ModelLoginState => {
  const base = { provider, method, status: 'waiting' as const };

  if (method === 'api_key') return { ...base, prompt: { type: 'secret', message: 'API key' } };

  if (provider === 'github-copilot') {
    return {
      ...base,
      code: { userCode: 'K7QF-2MXP', verificationUri: `${siteOrigin}/device` },
    };
  }

  if (provider === 'anthropic') return { ...base, prompt: ANTHROPIC_METHODS };

  return {
    ...base,
    url: `${siteOrigin}/sign-in`,
    prompt: { type: 'manual_code', message: 'Paste the code from the sign-in page' },
  };
};

const providersWith = (configured: ReadonlySet<string>): ModelProvider[] =>
  PROVIDERS.map((provider) => ({
    ...provider,
    configured: configured.has(provider.id),
    ...(configured.has(provider.id) ? { signOut: true } : {}),
    // The demo's scripted model answers as Claude whichever provider signs in.
    ...(configured.has(provider.id) ? { defaultModel: DEMO_MODEL } : {}),
  }));

const createDemoModelLogin = (siteOrigin: string, fresh: boolean): ModelLogin => {
  const configured = new Set<string>(fresh ? [] : SEEDED);
  let state: ModelLoginState | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;

  const finish = (provider: string) => {
    configured.add(provider);

    if (state?.provider === provider) state = { ...state, status: 'done', prompt: undefined };
  };

  const finishLater = (provider: string) => {
    clearTimeout(timer);
    timer = setTimeout(() => finish(provider), FINISH_MS);
  };

  return {
    status: async () => ({
      providers: providersWith(configured),
      models: DEMO_MODELS.filter((model) => configured.has(model.provider)),
      login: state,
    }),
    start: async (provider, method) => {
      clearTimeout(timer);
      state = waiting(provider, method, siteOrigin);

      if (method === 'oauth' && state.prompt?.type !== 'select') finishLater(provider);

      return state;
    },
    answer: (value) => {
      if (state?.status !== 'waiting') return;

      if (state.prompt?.type !== 'select') {
        finish(state.provider);

        return;
      }

      const step = ANTHROPIC_STEPS[value];

      if (!step) return;

      state = { ...state, url: `${siteOrigin}/sign-in`, prompt: step.prompt };

      if (step.callsBack) finishLater(state.provider);
    },
    cancel: () => {
      clearTimeout(timer);
      state = undefined;
    },
    signOut: async (provider) => {
      configured.delete(provider);
    },
  };
};

const demoToolRunner: ToolRunner = async (command, args) => {
  if (command === 'jira') return { ok: false, output: '' };

  if (command === 'gh' && args[0] === 'auth') return { ok: false, output: '' };

  return { ok: true, output: `${command} version 1.0.0 (demo)` };
};

const DEMO_PERMISSIONS: PermissionCheck[] = [
  { permission: 'app-management', granted: true },
  { permission: 'local-network', granted: true },
  { permission: 'full-disk', granted: true },
  { permission: 'accessibility', granted: false },
];

/**
 * Setup for the demo. Reading the login shell again would find the owner's real home and run his
 * profile, so a refresh reads nothing. Its permissions are fixed, since checking them asks macOS and
 * knocks on the router.
 */
export const createDemoSetup = (siteOrigin: string, fresh: boolean): SetupOptions => ({
  modelLogin: createDemoModelLogin(siteOrigin, fresh),
  toolRunner: demoToolRunner,
  refreshEnvironment: async () => 0,
  permissions: async () => DEMO_PERMISSIONS,
});

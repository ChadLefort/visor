import { PROVIDER_USAGE_LABELS as NAMES } from '@visor/shared/models/provider-usage';
import type {
  LoginMethod,
  ModelLogin,
  ModelLoginState,
  ModelProvider,
  PermissionCheck,
} from '@visor/shared/setup';
import type { ModelOption } from '@visor/shared/types';

import type { SetupOptions } from '~/server/setup/setup';
import type { ToolRunner } from '~/server/setup/tool-check';

import { DEMO_MODEL } from './models';

// An account sign-in finishes on its own after a moment, so the flow can be walked without a provider.
const FINISH_MS = 4000;

const PROVIDERS: Omit<ModelProvider, 'configured'>[] = [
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

// What each provider offers once signed in; the scripted demo model answers whichever is picked.
const DEMO_MODELS: ModelOption[] = [
  ['anthropic', DEMO_MODEL, 'Claude Opus 5.5'],
  ['anthropic', 'claude-sonnet-5-5', 'Claude Sonnet 5.5'],
  ['openai', 'gpt-6.1-sol', 'GPT-6.1 Sol'],
  ['github-copilot', 'gpt-6.1-sol', 'GPT-6.1 Sol'],
  ['github-copilot', 'claude-sonnet-5-5', 'Claude Sonnet 5.5'],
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

  if (provider === 'github-copilot')
    return {
      ...base,
      code: { userCode: 'K7QF-2MXP', verificationUri: `${siteOrigin}/device` },
    };

  return {
    ...base,
    url: `${siteOrigin}/sign-in`,
    prompt: { type: 'manual_code', message: 'Paste the code from the sign-in page' },
  };
};

/** Setup's model sign-in for the demo: no browser page, code or key ever leaves the machine. */
const createDemoModelLogin = (siteOrigin: string): ModelLogin => {
  const configured = new Set<string>();
  let state: ModelLoginState | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;

  const finish = (provider: string) => {
    configured.add(provider);

    if (state?.provider === provider) state = { ...state, status: 'done', prompt: undefined };
  };

  return {
    status: async () => ({
      providers: PROVIDERS.map((provider) => ({
        ...provider,
        configured: configured.has(provider.id),
        ...(configured.has(provider.id) ? { signOut: true } : {}),
        // The demo's scripted model answers as Claude whichever provider signs in.
        ...(configured.has(provider.id) ? { defaultModel: DEMO_MODEL } : {}),
      })),
      models: DEMO_MODELS.filter((model) => configured.has(model.provider)),
      login: state,
    }),
    start: async (provider, method) => {
      clearTimeout(timer);
      state = waiting(provider, method, siteOrigin);

      if (method === 'oauth') timer = setTimeout(() => finish(provider), FINISH_MS);

      return state;
    },
    answer: () => {
      if (state?.status === 'waiting') finish(state.provider);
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

// Git and gh are ready, gh needs a sign-in, Jira is missing and visor is there: every state shows.
const demoToolRunner: ToolRunner = async (command, args) => {
  if (command === 'jira') return { ok: false, output: '' };

  if (command === 'gh' && args[0] === 'auth') return { ok: false, output: '' };

  return { ok: true, output: `${command} version 1.0.0 (demo)` };
};

// Granted but for Accessibility, so a missing permission shows too.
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
export const createDemoSetup = (siteOrigin: string): SetupOptions => ({
  modelLogin: createDemoModelLogin(siteOrigin),
  toolRunner: demoToolRunner,
  refreshEnvironment: async () => 0,
  permissions: async () => DEMO_PERMISSIONS,
});

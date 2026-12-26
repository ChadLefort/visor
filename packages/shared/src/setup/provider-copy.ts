import { docsUrl } from '../site';
import type { ModelLoginState, ModelProvider } from './setup';

export const PROVIDER_COPY: Readonly<
  Record<string, { tile: string; row: string; note?: string; docs?: string }>
> = {
  'claude-code': {
    tile: 'Your Claude plan',
    row: 'Claude plan',
    docs: docsUrl('connect/models/#claude-through-claude-code'),
  },
  anthropic: {
    tile: 'Your Claude account',
    row: 'Claude account',
    note: 'Billed at API prices, not against your Claude plan.',
  },
  'openai-codex': { tile: 'Your ChatGPT plan, with usage', row: 'ChatGPT plan' },
  openai: { tile: 'OpenAI API, by key or ChatGPT sign-in', row: 'OpenAI account' },
  'github-copilot': { tile: 'Your GitHub account', row: 'GitHub account' },
  antigravity: {
    tile: 'Your Google account, with its AI plan',
    row: 'Google AI plan',
    docs: docsUrl('connect/models/#antigravity'),
  },
  xai: { tile: 'SuperGrok or X Premium', row: 'xAI account' },
  openrouter: { tile: 'OpenRouter account', row: 'OpenRouter account' },
};

export const providerTile = (provider: ModelProvider) =>
  PROVIDER_COPY[provider.id]?.tile ?? (provider.signIn ? 'Your account' : 'API key');

export const providerRow = (provider: ModelProvider, account?: string) => {
  const kind = PROVIDER_COPY[provider.id]?.row ?? (provider.signIn ? 'Account' : 'API key');

  return account ? `${kind} · ${account}` : kind;
};

export const CLAUDE_CODE = 'claude-code';

export const FEATURED = [CLAUDE_CODE, 'openai-codex', 'github-copilot', 'antigravity'];

const rank = ({ id }: ModelProvider) => FEATURED.indexOf(id);

export const featuredProviders = (providers: readonly ModelProvider[]) => ({
  first: providers.filter((each) => rank(each) >= 0).toSorted((a, b) => rank(a) - rank(b)),
  rest: providers.filter((each) => rank(each) < 0),
});

// oxlint-disable-next-line visor/comments -- what its provider's own login does
// Claude Code signs in by itself, and its provider's login only says so, so Visor shows how instead
// of starting one.
export const signsItselfIn = ({ id }: Pick<ModelProvider, 'id'>) => id === CLAUDE_CODE;

export const CLAUDE_PLAN = {
  title: 'Sign in to Claude Code',
  about: "Visor uses Claude Code's own sign-in.",
  install: "Install Claude Code, if you haven't.",
  installCommand: 'curl -fsSL https://claude.ai/install.sh | bash',
  signIn:
    "Sign in with your Claude plan. If your terminal can't find claude, type ~/.local/bin/claude instead.",
  command: 'claude auth login',
  after: 'Come back here and check again. Claude Code shows as connected, with its models.',
  missing: "Claude Code isn't signed in yet.",
} as const;

const hostOf = (url: string, fallback: string) =>
  URL.canParse(url) ? new URL(url).host : fallback;

export const loginTitle = ({ method }: Pick<ModelLoginState, 'method'>, name: string) =>
  method === 'api_key' ? `Add your ${name} key` : `Sign in to ${name}`;

export const loginDone = ({ method }: Pick<ModelLoginState, 'method'>, name: string) =>
  method === 'api_key' ? `Saved your ${name} key.` : `Signed in to ${name}.`;

export const loginPage = (name: string) => `Open the ${name} sign-in page and approve Visor.`;

// Device codes go to the provider's own page, like github.com or auth.openai.com.
export const loginCode = ({ verificationUri }: { verificationUri: string }, name: string) => {
  const host = hostOf(verificationUri, name);

  return { host, about: `Copy this code, then enter it on ${host}.` };
};

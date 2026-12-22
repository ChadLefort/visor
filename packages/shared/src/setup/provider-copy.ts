import { docsUrl } from '../site';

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

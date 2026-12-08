// oxlint-disable-next-line visor/comments -- the icon module is 30 kB of the first page load
/** Kept apart from the icons so the pet picker, which every page loads, doesn't pull them in. */
const PROVIDER_RULES = [
  { match: /claude-code|claude-cli/, name: 'ClaudeCode', sample: 'claude-code' },
  { match: /anthropic|claude/, name: 'Claude', sample: 'anthropic' },
  { match: /openai|codex/, name: 'OpenAI', sample: 'openai' },
  { match: /copilot|github/, name: 'Github', sample: 'copilot' },
  { match: /antigravity/, name: 'Antigravity', sample: 'antigravity' },
  { match: /google|gemini/, name: 'Google', sample: 'google' },
  { match: /^meta/, name: 'Meta', sample: 'meta' },
  { match: /openrouter/, name: 'OpenRouter', sample: 'openrouter' },
  { match: /xai|grok/, name: 'Xai', sample: 'xai' },
  { match: /fireworks/, name: 'Fireworks', sample: 'fireworks' },
  { match: /vercel/, name: 'Vercel', sample: 'vercel' },
  { match: /opencode/, name: 'OpenCode', sample: 'opencode' },
  // Only Pi itself: "copilot" and others have "pi" in them.
  { match: /^pi$/, name: 'Pi', sample: 'pi' },
] as const;

export type ProviderMarkName = (typeof PROVIDER_RULES)[number]['name'];

export const PROVIDER_MARKS = PROVIDER_RULES.map(({ match, name, sample }) => ({
  pattern: match.source,
  name,
  sample,
}));

export const providerMarkName = (provider: string): ProviderMarkName | undefined =>
  PROVIDER_RULES.find(({ match }) => match.test(provider))?.name;

export const hasProviderMark = (provider: string) => providerMarkName(provider) !== undefined;

export const sharesProviderIcon = (first: string, second: string) =>
  providerMarkName(first) === providerMarkName(second);

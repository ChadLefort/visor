// oxlint-disable-next-line visor/comments -- kept apart from the icons, 30 kB of the first page load, so the pet picker, which every page loads, doesn't pull them in
const PROVIDER_RULES = [
  { match: /claude-code|claude-cli/, name: 'ClaudeCode', tone: 'orange', sample: 'claude-code' },
  { match: /anthropic|claude/, name: 'Claude', tone: 'yellow', sample: 'anthropic' },
  { match: /openai|codex/, name: 'OpenAI', tone: 'green', sample: 'openai' },
  { match: /copilot|github/, name: 'Github', tone: 'purple', sample: 'copilot' },
  { match: /antigravity/, name: 'Antigravity', tone: 'blue', sample: 'antigravity' },
  { match: /google|gemini/, name: 'Google', tone: 'cyan', sample: 'google' },
  { match: /^meta/, name: 'Meta', tone: 'blue', sample: 'meta' },
  { match: /openrouter/, name: 'OpenRouter', tone: 'teal', sample: 'openrouter' },
  { match: /xai|grok/, name: 'Xai', tone: 'red', sample: 'xai' },
  { match: /fireworks/, name: 'Fireworks', tone: 'red', sample: 'fireworks' },
  { match: /vercel/, name: 'Vercel', tone: 'cyan', sample: 'vercel' },
  { match: /opencode/, name: 'OpenCode', tone: 'yellow', sample: 'opencode' },
  // Only Pi itself: "copilot" and others have "pi" in them.
  { match: /^pi$/, name: 'Pi', tone: 'teal', sample: 'pi' },
] as const;

export type ProviderMarkName = (typeof PROVIDER_RULES)[number]['name'];

export const PROVIDER_MARKS = PROVIDER_RULES.map(({ match, name, tone, sample }) => ({
  pattern: match.source,
  name,
  tone,
  sample,
}));

export const providerMarkName = (provider: string): ProviderMarkName | undefined =>
  PROVIDER_RULES.find(({ match }) => match.test(provider))?.name;

export const providerTone = (provider: string) => {
  const rule = PROVIDER_RULES.find(({ match }) => match.test(provider));

  return rule && `var(--${rule.tone})`;
};

export const hasProviderMark = (provider: string) => providerMarkName(provider) !== undefined;

export const sharesProviderIcon = (first: string, second: string) =>
  providerMarkName(first) === providerMarkName(second);

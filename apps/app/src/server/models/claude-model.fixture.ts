export const claudeModel = (id: string) => ({
  id,
  name: `${id} (Claude Code)`,
  provider: 'claude-code',
  api: 'claude-code-stream-json',
  baseUrl: 'process://claude-code',
  input: ['text' as const],
  cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
  reasoning: true,
  contextWindow: 200_000,
  maxTokens: 64_000,
});

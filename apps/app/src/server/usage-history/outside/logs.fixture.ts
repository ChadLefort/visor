import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';

type Tokens = { input: number; output: number; cacheRead: number };

type Response = { model: string; session: string; id: string; at: number; cwd: string };

export const claudeResponse = (
  { model, session, id, at, cwd }: Response,
  { input, output, cacheRead }: Tokens,
) => ({
  type: 'assistant',
  sessionId: session,
  cwd,
  timestamp: new Date(at).toISOString(),
  message: {
    id,
    role: 'assistant',
    model,
    content: [],
    usage: {
      input_tokens: input,
      output_tokens: output,
      cache_read_input_tokens: cacheRead,
      cache_creation_input_tokens: 0,
    },
  },
});

export const codexSession = (id: string, cwd: string, model: string) => [
  { type: 'session_meta', payload: { id, cwd } },
  { type: 'turn_context', payload: { model } },
];

export const codexCount = (at: number, total: number, { input, output, cacheRead }: Tokens) => ({
  type: 'event_msg',
  timestamp: new Date(at).toISOString(),
  payload: {
    type: 'token_count',
    info: {
      total_token_usage: { total_tokens: total },
      last_token_usage: {
        input_tokens: input + cacheRead,
        cached_input_tokens: cacheRead,
        cache_write_input_tokens: 0,
        output_tokens: output,
      },
    },
  },
});

type CopilotTokens = { model: string } & Tokens;

const copilotTokens = ({ input, output, cacheRead }: Tokens) => ({
  inputTokens: input + cacheRead,
  outputTokens: output,
  cacheReadTokens: cacheRead,
  cacheWriteTokens: 0,
});

export const copilotStart = (sessionId: string, cwd: string) => ({
  type: 'session.start',
  id: `${sessionId}-start`,
  data: { sessionId, context: { cwd } },
});

export const copilotRequest = (
  { id, at, accounting }: { id: string; at: number; accounting?: object },
  { model, ...tokens }: CopilotTokens,
) => ({
  type: 'session.usage_record',
  id,
  timestamp: new Date(at).toISOString(),
  data: { usage: { model, ...copilotTokens(tokens), ...(accounting ? { accounting } : {}) } },
});

export const copilotShutdown = (
  { id, at, watermarks }: { id: string; at: number; watermarks?: Record<string, number> },
  { model, ...tokens }: CopilotTokens,
) => ({
  type: 'session.shutdown',
  id,
  timestamp: new Date(at).toISOString(),
  data: {
    modelMetrics: { [model]: { usage: copilotTokens(tokens) } },
    ...(watermarks ? { usageAccountingWatermarks: watermarks } : {}),
  },
});

export const piSession = (id: string, cwd: string) => ({ type: 'session', id, cwd });

export const piResponse = (
  { id, at, provider, model }: { id: string; at: number; provider: string; model: string },
  tokens: Tokens,
  cost: number,
) => ({
  type: 'message',
  id,
  message: {
    role: 'assistant',
    provider,
    model,
    timestamp: at,
    usage: { ...tokens, cacheWrite: 0, cost: { total: cost } },
  },
});

export const logLines = (lines: readonly unknown[]) =>
  lines.map((line) => `${JSON.stringify(line)}\n`).join('');

export const writeLog = async (home: string, path: string, lines: readonly unknown[]) => {
  const file = join(home, path);

  await mkdir(dirname(file), { recursive: true });
  await writeFile(file, logLines(lines));

  return file;
};

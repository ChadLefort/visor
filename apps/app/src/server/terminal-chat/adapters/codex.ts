import { readdir } from 'node:fs/promises';
import { basename, join } from 'node:path';

import { JsonObjectSchema, looseList, LooseTextSchema } from '@visor/shared/wire';
import * as z from 'zod/mini';

import { codexDirectory } from '~/server/runtime/home';

import {
  cleanUserText,
  extractImageBlocks,
  extractTextBlocks,
  looseRecord,
  normalizeCwd,
  normalizeToolName,
  parseJsonLines,
  readHeadLines,
  sanitizeSessionId,
  toolCallMessage,
  toolResultMessage,
  trimTitle,
} from '../normalize';
import { assertSafeTranscriptFile, readBoundedTail } from '../safe-fs';
import {
  applyLiveSettings,
  createParseState,
  finishParsedTranscript,
  jsonLinesTranscript,
  metaByModification,
  readLiveSettings,
  recordModel,
  recordThinkingLevel,
  recordThought,
  TokenCountSchema,
} from './shared';
import type { TranscriptParseState } from './shared';
import type {
  FileTranscriptAdapter,
  ParsedTranscript,
  SubagentListing,
  TranscriptCandidate,
  TranscriptEnrichContext,
  TranscriptSubagent,
} from './types';

const MAX_RECENT_DAYS = 14;
const MAX_SCAN_FILES = 40;
const MAX_CANDIDATES = 25;

const codexRoot = (env: NodeJS.ProcessEnv) => join(codexDirectory(env), 'sessions');
const codexConfigPath = (env: NodeJS.ProcessEnv) => join(codexDirectory(env), 'config.toml');

const QUOTED = /^(?:"([^"]+)"|'([^']+)')/;

const codexConfigValue = (raw: string, key: string): string | undefined => {
  for (const rawLine of raw.split('\n')) {
    const line = rawLine.trim();

    if (!line || line.startsWith('#')) continue;

    if (line.startsWith('[')) break;

    const equals = line.indexOf('=');

    if (equals < 0 || line.slice(0, equals).trim() !== key) continue;

    const match = QUOTED.exec(line.slice(equals + 1).trim());
    const value = (match?.[1] ?? match?.[2])?.trim();

    if (value) return value;
  }

  return undefined;
};

const codexSettings = (raw: string) => ({
  model: codexConfigValue(raw, 'model'),
  thinkingLevel: codexConfigValue(raw, 'model_reasoning_effort'),
});

const sortedSubdirs = async (dir: string, max: number) =>
  (await readdir(dir, { withFileTypes: true }).catch(() => []))
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .toSorted()
    .reverse()
    .slice(0, max);

const collectRolloutFiles = async (root: string): Promise<string[]> => {
  const files: string[] = [];
  const years = await sortedSubdirs(root, 3);
  let daysChecked = 0;

  for (const year of years) {
    const months = await sortedSubdirs(join(root, year), 12);

    for (const month of months) {
      const days = await sortedSubdirs(join(root, year, month), MAX_RECENT_DAYS);

      for (const day of days) {
        if (daysChecked >= MAX_RECENT_DAYS || files.length >= MAX_SCAN_FILES) return files;

        daysChecked += 1;

        const dayDir = join(root, year, month, day);
        const entries = await readdir(dayDir, { withFileTypes: true }).catch(() => []);

        for (const entry of entries) {
          if (
            entry.isFile() &&
            entry.name.startsWith('rollout-') &&
            entry.name.endsWith('.jsonl')
          ) {
            files.push(join(dayDir, entry.name));
          }
        }
      }
    }
  }

  return files.slice(0, MAX_SCAN_FILES);
};

const CODEX_TEXT_TYPES = new Set(['text', 'input_text', 'output_text']);

const SPAWN_FIELDS = {
  agent_nickname: LooseTextSchema,
  agent_role: LooseTextSchema,
  parent_thread_id: LooseTextSchema,
};

const CodexPayloadSchema = looseRecord({
  ...SPAWN_FIELDS,
  type: LooseTextSchema,
  id: LooseTextSchema,
  cwd: LooseTextSchema,
  model: LooseTextSchema,
  effort: z.optional(z.unknown()),
  source: looseRecord({ subagent: z.optional(z.unknown()) }),
  role: LooseTextSchema,
  message: LooseTextSchema,
  text: LooseTextSchema,
  content: z.optional(z.unknown()),
  summary: looseList(looseRecord({ text: LooseTextSchema })),
  call_id: LooseTextSchema,
  name: LooseTextSchema,
  arguments: z.optional(z.unknown()),
  input: z.optional(z.unknown()),
  output: z.optional(z.unknown()),
  info: looseRecord({
    model_context_window: TokenCountSchema,
    last_token_usage: looseRecord({
      total_tokens: TokenCountSchema,
      input_tokens: TokenCountSchema,
      cached_input_tokens: TokenCountSchema,
    }),
  }),
  error: LooseTextSchema,
  additional_details: LooseTextSchema,
  reason: LooseTextSchema,
  to_model: LooseTextSchema,
});

type CodexPayload = z.output<typeof CodexPayloadSchema>;

const CodexEntrySchema = z.object({
  type: LooseTextSchema,
  timestamp: z.optional(z.unknown()),
  payload: CodexPayloadSchema,
});

type CodexEntry = z.output<typeof CodexEntrySchema>;

const SubagentSourceSchema = looseRecord({ thread_spawn: looseRecord(SPAWN_FIELDS) });

type CodexSpawn = { parentId?: string; name?: string };

// A thread Codex runs as a subagent says so in its source. One spawned for another thread names
// that thread, which other kinds, like a review, leave out.
const spawnOf = (meta: CodexPayload): CodexSpawn | undefined => {
  const source = meta.source.subagent;

  if (source === undefined) return undefined;

  const spawned = SubagentSourceSchema.parse(source).thread_spawn;

  const name = [meta.agent_nickname, spawned.agent_nickname, meta.agent_role, spawned.agent_role]
    .map((value) => value.trim())
    .find(Boolean);

  return {
    parentId: sanitizeSessionId(spawned.parent_thread_id || meta.parent_thread_id),
    ...(name ? { name } : {}),
  };
};

// oxlint-disable-next-line visor/comments -- the size of what Codex writes ahead of the first message
// Codex writes its instructions on the first line, over 20 KB, and the first message well after it.
const HEAD_SCAN_BYTES = 262_144;

const codexCandidateMeta = async (filePath: string) => {
  const head = await readHeadLines(filePath, CodexEntrySchema, HEAD_SCAN_BYTES);
  let id: string | undefined;
  let cwd: string | undefined;
  let title: string | undefined;
  let spawn: CodexSpawn | undefined;

  for (const entry of head) {
    const { payload } = entry;

    if (entry.type === 'session_meta') {
      if (payload.id) id = sanitizeSessionId(payload.id);

      if (payload.cwd) cwd = normalizeCwd(payload.cwd);

      spawn = spawnOf(payload);
    }

    if (!title && entry.type === 'event_msg' && payload.type === 'user_message') {
      title = trimTitle(cleanUserText(payload.message || payload.text));
    }

    if (
      !title &&
      entry.type === 'response_item' &&
      payload.type === 'message' &&
      payload.role === 'user'
    ) {
      title = trimTitle(cleanUserText(extractTextBlocks(payload.content, CODEX_TEXT_TYPES)));
    }
  }

  return { id, cwd, title, spawn };
};

const codexMeta = metaByModification(codexCandidateMeta);

const UNREAD_META: Awaited<ReturnType<typeof codexCandidateMeta>> = {
  id: undefined,
  cwd: undefined,
  title: undefined,
  spawn: undefined,
};

const readRollouts = async (root: string) => {
  const read = await Promise.all(
    (await collectRolloutFiles(root)).map(async (filePath) => {
      const safe = await assertSafeTranscriptFile(root, filePath).catch(() => undefined);

      if (!safe) return undefined;

      const meta = await codexMeta(safe.path, safe.mtimeMs).catch(() => UNREAD_META);
      const id = meta.id ?? sanitizeSessionId(basename(filePath, '.jsonl'));

      if (!id) return undefined;

      const candidate: TranscriptCandidate = {
        id,
        filePath: safe.path,
        cwd: meta.cwd,
        title: meta.title,
        ...(safe.birthtimeMs > 0 ? { createdAt: safe.birthtimeMs } : {}),
        updatedAt: safe.mtimeMs,
      };

      return { candidate, spawn: meta.spawn };
    }),
  );

  return read.filter((rollout) => rollout !== undefined);
};

const discoverCodex = async (
  cwd: string | undefined,
  env: NodeJS.ProcessEnv,
): Promise<TranscriptCandidate[]> => {
  const expectedCwd = cwd ? normalizeCwd(cwd) : undefined;

  return (await readRollouts(codexRoot(env)))
    .filter(({ candidate, spawn }) => !spawn && (!expectedCwd || candidate.cwd === expectedCwd))
    .map(({ candidate }) => candidate)
    .toSorted((a, b) => b.updatedAt - a.updatedAt)
    .slice(0, MAX_CANDIDATES);
};

const TURN_STARTS = new Set(['task_started', 'turn_started']);
const TURN_ENDS = new Set(['task_complete', 'turn_complete', 'turn_aborted']);

const lastTurnRunning = metaByModification(async (filePath: string) => {
  const kinds = parseJsonLines((await readBoundedTail(filePath, 65_536)).text, CodexEntrySchema)
    .filter((entry) => entry.type === 'event_msg')
    .map((entry) => entry.payload.type);

  const last = kinds.findLast((kind) => TURN_STARTS.has(kind) || TURN_ENDS.has(kind));

  return !last || TURN_STARTS.has(last);
});

const listCodexSubagents = async (
  session: TranscriptCandidate,
  env: NodeJS.ProcessEnv,
): Promise<SubagentListing> => {
  const children = (await readRollouts(codexRoot(env))).filter(
    ({ spawn }) => spawn?.parentId === session.id,
  );

  const agents = await Promise.all(
    children.map(async ({ candidate, spawn }): Promise<TranscriptSubagent> => ({
      ...candidate,
      name: spawn?.name ?? 'Subagent',
      ...(candidate.title ? { description: candidate.title } : {}),
      state: (await lastTurnRunning(candidate.filePath, candidate.updatedAt)) ? 'running' : 'done',
    })),
  );

  return {
    agents,
    watchPaths: agents.filter(({ state }) => state === 'running').map(({ filePath }) => filePath),
  };
};

const pushUniqueMessage = (
  state: TranscriptParseState,
  id: string,
  role: 'user' | 'assistant',
  value: string,
  images?: ReturnType<typeof extractImageBlocks>,
) => {
  const trimmed = role === 'user' ? cleanUserText(value) : value.trim();
  const hasImages = Boolean(images && images.length > 0);

  if (!trimmed && !hasImages) return;

  const previous = state.messages.at(-1);

  if (previous?.role === role && previous.text === trimmed && !hasImages) return;

  state.messages.push({ id, role, text: trimmed, ...(hasImages ? { images } : {}) });
};

const extractReasoningText = (payload: CodexPayload): string => {
  const summary = payload.summary
    .map((item) => item.text)
    .filter(Boolean)
    .join('\n');

  if (summary.trim()) return summary.trim();

  return extractTextBlocks(payload.content, new Set(['text', 'reasoning_text', 'summary_text']));
};

const normalizeCodexToolArgs = (rawArgs: unknown): unknown => {
  if (typeof rawArgs !== 'string' || !rawArgs.trim().startsWith('{')) return rawArgs;

  try {
    const parsed = JsonObjectSchema.safeParse(JSON.parse(rawArgs)).data;

    return parsed && typeof parsed.cmd === 'string' && parsed.command === undefined
      ? { ...parsed, command: parsed.cmd }
      : rawArgs;
  } catch {
    return rawArgs;
  }
};

const handleResponseItem = (payload: CodexPayload, id: string, state: TranscriptParseState) => {
  const kind = payload.type;

  if (kind === 'message') {
    const { role } = payload;
    const body = extractTextBlocks(payload.content, CODEX_TEXT_TYPES);
    const images = role === 'user' ? extractImageBlocks(payload.content) : [];

    if (role === 'user' || role === 'assistant') pushUniqueMessage(state, id, role, body, images);

    return;
  }

  if (kind === 'reasoning') {
    const thought = extractReasoningText(payload);

    if (thought) recordThought(state, `${id}:thinking`, thought);

    return;
  }

  if (kind === 'function_call' || kind === 'custom_tool_call') {
    const callId = payload.call_id || id;
    const name = normalizeToolName(payload.name || 'tool');
    const args = normalizeCodexToolArgs(payload.arguments ?? payload.input ?? {});

    state.openTools.set(callId, { name, args });
    state.messages.push(toolCallMessage(id, callId, name, args));

    return;
  }

  if (kind === 'function_call_output' || kind === 'custom_tool_call_output') {
    const callId = payload.call_id || id;
    const open = state.openTools.get(callId);

    state.openTools.delete(callId);

    const output =
      typeof payload.output === 'string'
        ? payload.output
        : extractTextBlocks(payload.output, CODEX_TEXT_TYPES) ||
          JSON.stringify(payload.output ?? '');

    state.messages.push(toolResultMessage(id, callId, open?.name ?? 'tool', output));
  }
};

const pushCodexError = (
  state: TranscriptParseState,
  id: string,
  message: string,
  error: boolean,
) => {
  const trimmed = message.trim();

  if (!trimmed) return;

  const previous = state.messages.at(-1);

  if (
    previous?.role === 'system' &&
    Boolean(previous.error) === error &&
    previous.text === trimmed
  ) {
    return;
  }

  state.messages.push({ id, role: 'system', text: trimmed, ...(error ? { error: true } : {}) });
};

const handleEventMsg = (
  payload: CodexPayload,
  id: string,
  timestamp: unknown,
  state: TranscriptParseState,
) => {
  const kind = payload.type;

  if (kind === 'user_message') {
    pushUniqueMessage(state, id, 'user', payload.message || payload.text);
  } else if (kind === 'agent_message') {
    pushUniqueMessage(state, id, 'assistant', payload.message || payload.text);
  } else if (kind === 'token_count') {
    const { info } = payload;
    const last = info.last_token_usage;
    const tokens = last.total_tokens || last.input_tokens + last.cached_input_tokens;

    if (tokens > 0) state.contextTokens = tokens;

    const windowSize = info.model_context_window;

    if (windowSize > 0) state.contextWindow = windowSize;
  } else if (kind === 'error' || kind === 'stream_error') {
    const primary = payload.message.trim() || payload.error.trim();
    const extra = payload.additional_details.trim();

    const combined =
      extra && primary && !primary.includes(extra) ? `${primary}\n${extra}` : primary || extra;

    pushCodexError(state, id, combined || 'Codex request failed.', true);
  } else if (kind === 'turn_aborted') {
    state.openTools.clear();

    const reason = payload.reason.trim();
    const interrupted = reason === 'interrupted';

    const message =
      payload.message.trim() ||
      (interrupted ? 'Turn interrupted.' : reason ? `Turn aborted (${reason}).` : 'Turn aborted.');

    pushCodexError(state, id, message, !interrupted);
  } else if (kind === 'warning') {
    pushCodexError(state, id, payload.message, false);
  } else if (kind === 'model_reroute') {
    recordModel(state, payload.to_model, timestamp);
  }
};

const parseCodexTranscript = (entries: readonly CodexEntry[], limit: number): ParsedTranscript => {
  const state = createParseState();

  entries.forEach((entry, index) => {
    const id = `codex-${index}`;
    const { payload } = entry;

    if (entry.type === 'session_meta' || entry.type === 'turn_context') {
      recordModel(state, payload.model, entry.timestamp);
      recordThinkingLevel(state, payload.effort);

      return;
    }

    if (entry.type === 'response_item') handleResponseItem(payload, id, state);
    else if (entry.type === 'event_msg') handleEventMsg(payload, id, entry.timestamp, state);
  });

  const parsed = finishParsedTranscript(state, limit);

  // Codex submits after its last question, with no review to confirm.
  return parsed.question ? { ...parsed, question: { ...parsed.question, confirm: false } } : parsed;
};

const enrichCodex = async (
  parsed: ParsedTranscript,
  context: TranscriptEnrichContext,
): Promise<ParsedTranscript> => {
  return applyLiveSettings(
    parsed,
    await readLiveSettings(codexConfigPath(context.env), codexSettings),
  );
};

export const codexAdapter: FileTranscriptAdapter = {
  harness: 'codex',
  rootDir: codexRoot,
  discover: discoverCodex,
  ...jsonLinesTranscript(CodexEntrySchema, parseCodexTranscript),
  extraWatchPaths: (_sessionId, env) => [codexConfigPath(env)],
  enrich: enrichCodex,
  // oxlint-disable-next-line visor/comments
  // Esc while a steer waits for the next tool call interrupts the turn and submits it.
  sendNow: { keys: ['\u001b'], onePerPress: false },
  subagents: listCodexSubagents,
};

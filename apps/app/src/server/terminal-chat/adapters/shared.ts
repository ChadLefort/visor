import { constants, Database } from 'bun:sqlite';
import { readdir, readFile, stat } from 'node:fs/promises';
import { basename, join } from 'node:path';
import { pathToFileURL } from 'node:url';

import type { Message } from '@visor/shared/chats/transcript';
import { ThinkingLevelSchema } from '@visor/shared/models/model-options';
import type { ThinkingLevel } from '@visor/shared/models/model-options';
import type {
  TerminalChatQuestion,
  TerminalChatQuestionSubmitMode,
} from '@visor/shared/terminal/terminal-chat';
import { TOOL_NAMES } from '@visor/shared/tools/tool-catalog';
import { JsonObjectSchema, LooseTextSchema } from '@visor/shared/wire';
import { LRUCache } from 'lru-cache';
import * as z from 'zod/mini';

import type { PendingLocalImage } from '../images';
import {
  createJsonLines,
  finalizeTranscript,
  looseRecord,
  normalizeCwd,
  normalizeToolName,
  openToolsToLive,
  parseJsonLines,
  parseQuestionInput,
  sanitizeSessionId,
  toolCallMessage,
} from '../normalize';
import type { OpenTool } from '../normalize';
import { assertSafeTranscriptFile } from '../safe-fs';
import type { ParsedTranscript, TranscriptCandidate, TranscriptParser } from './types';

const MAX_PROJECT_DIRS = 40;
const MAX_CANDIDATES = 30;

export type TranscriptParseState = {
  messages: Message[];
  openTools: Map<string, OpenTool>;
  pendingImages: PendingLocalImage[];
  thinkingLevel?: ThinkingLevel;
  lastThinkingAtMs?: number;
  model?: string;
  lastModelAtMs?: number;
  contextTokens?: number;
  contextWindow?: number;
};

export type LiveSettings = { model?: string; thinkingLevel?: ThinkingLevel; mtimeMs: number };

type SettingsFields = { model?: string; thinkingLevel?: unknown };

export const TokenCountSchema = z.catch(z.number().check(z.positive()), 0);

export const qualifyProviderModel = (provider: string, model: string): string => {
  const trimmed = model.trim();

  if (!trimmed) return '';

  const prefix = provider.trim();

  return prefix && !trimmed.includes('/') ? `${prefix}/${trimmed}` : trimmed;
};

const parseTimestampMs = (value: unknown): number => {
  if (typeof value === 'number' && Number.isFinite(value) && value > 0) return value;

  if (typeof value !== 'string' || !value.trim()) return 0;

  const parsed = Date.parse(value);

  return Number.isFinite(parsed) ? parsed : 0;
};

export const recordModel = (state: TranscriptParseState, model: string, timestamp?: unknown) => {
  const trimmed = model.trim();

  if (!trimmed) return;

  state.model = trimmed;

  const ts = parseTimestampMs(timestamp);

  if (ts > 0) state.lastModelAtMs = Math.max(state.lastModelAtMs ?? 0, ts);
};

const openAndRead = (address: string, flags: number) => {
  const db = new Database(address, flags);

  try {
    // oxlint-disable-next-line visor/comments -- SQLite opens the file at the first read, not in the constructor
    db.query('PRAGMA schema_version').get();

    return db;
  } catch (error) {
    db.close();
    throw error;
  }
};

const openReadonlySqlite = (dbPath: string): Database | undefined => {
  try {
    return openAndRead(dbPath, constants.SQLITE_OPEN_READONLY);
  } catch {
    try {
      return openAndRead(
        `${pathToFileURL(dbPath).href}?immutable=1`,
        constants.SQLITE_OPEN_READONLY | constants.SQLITE_OPEN_URI,
      );
    } catch {
      return undefined;
    }
  }
};

export const withReadonlySqlite = <T>(
  dbPath: string,
  fallback: T,
  read: (db: Database) => T,
): T => {
  const db = openReadonlySqlite(dbPath);

  if (!db) return fallback;

  try {
    return read(db);
  } catch {
    return fallback;
  } finally {
    db.close();
  }
};

export const readLiveSettings = async (
  filePath: string,
  extract: (raw: string) => SettingsFields,
): Promise<LiveSettings | undefined> => {
  try {
    const [info, raw] = await Promise.all([stat(filePath), readFile(filePath, 'utf8')]);
    const fields = extract(raw);
    const model = fields.model?.trim();
    const thinkingLevel = ThinkingLevelSchema.safeParse(fields.thinkingLevel).data;

    return {
      ...(model ? { model } : {}),
      ...(thinkingLevel ? { thinkingLevel } : {}),
      mtimeMs: info.mtimeMs,
    };
  } catch {
    return undefined;
  }
};

const JsonSettingsSchema = z.looseObject({ model: LooseTextSchema });

export const jsonSettings =
  (levelField?: string) =>
  (raw: string): SettingsFields => {
    const parsed = JsonSettingsSchema.safeParse(JSON.parse(raw));

    if (!parsed.success) return {};

    return {
      model: parsed.data.model,
      ...(levelField ? { thinkingLevel: parsed.data[levelField] } : {}),
    };
  };

export const applyLiveSettings = (
  parsed: ParsedTranscript,
  live: LiveSettings | undefined,
): ParsedTranscript => {
  if (!live) return parsed;

  const lastModelAtMs = parsed.lastModelAtMs ?? 0;
  const newer = !parsed.model || (lastModelAtMs > 0 && live.mtimeMs > lastModelAtMs);
  const model = live.model && newer ? live.model : parsed.model;
  const thinkingAtMs = parsed.lastThinkingAtMs ?? 0;

  const thinkingLevel =
    thinkingAtMs > 0 && live.mtimeMs > thinkingAtMs
      ? (live.thinkingLevel ?? parsed.thinkingLevel)
      : (parsed.thinkingLevel ?? live.thinkingLevel);

  return { ...parsed, ...(model ? { model } : {}), ...(thinkingLevel ? { thinkingLevel } : {}) };
};

export const recordThought = (state: TranscriptParseState, id: string, thought: string) => {
  state.messages.push({ id, role: 'assistant', text: '', thinking: thought });
};

export const recordThinkingLevel = (
  state: TranscriptParseState,
  value: unknown,
  timestamp?: unknown,
) => {
  if (typeof value !== 'string') return;

  state.thinkingLevel = ThinkingLevelSchema.safeParse(value).data;

  const ts = parseTimestampMs(timestamp);

  if (state.thinkingLevel && ts > 0) state.lastThinkingAtMs = ts;
};

export const jsonLinesTranscript = <S extends z.core.$ZodType>(
  schema: S,
  parse: (
    entries: readonly z.output<S>[],
    limit: number,
    agentId: string | undefined,
  ) => ParsedTranscript,
): TranscriptParser => ({
  parse: (raw, limit, agentId) => parse(parseJsonLines(raw, schema), limit, agentId),
  open: () => {
    const lines = createJsonLines(schema);

    return { add: lines.add, parse: (limit, agentId) => parse(lines.entries(), limit, agentId) };
  },
});

export const createParseState = (): TranscriptParseState => ({
  messages: [],
  openTools: new Map(),
  pendingImages: [],
});

const findOpenMenuQuestion = (
  openTools: ReadonlyMap<string, OpenTool>,
): TerminalChatQuestion | undefined => {
  for (const [callId, tool] of [...openTools.entries()].reverse()) {
    if (tool.name !== TOOL_NAMES.ask) continue;

    const parsed = parseQuestionInput(callId, tool.args, 'tui-menu');

    if (parsed) return parsed;
  }

  return undefined;
};

// Pi's `ask_user_question` extension answers inside its own call, and its result says so.
const ANSWERED = /User has answered your questions|User declined to answer questions/;

const findOpenPromptQuestion = (messages: readonly Message[]): TerminalChatQuestion | undefined => {
  const settledIds = new Set(
    messages.flatMap((msg) =>
      msg.toolPhase === 'result' &&
      msg.toolCallId &&
      (msg.error === true || ANSWERED.test(msg.text ?? ''))
        ? [msg.toolCallId]
        : [],
    ),
  );

  for (let index = messages.length - 1; index >= 0; index -= 1) {
    const msg = messages[index];

    if (!msg) continue;

    if (msg.role === 'user') return undefined;

    if (msg.toolName !== TOOL_NAMES.ask || msg.toolPhase !== 'call') continue;

    if (msg.toolCallId && settledIds.has(msg.toolCallId)) continue;

    const parsed = parseQuestionInput(msg.toolCallId ?? msg.id, msg.toolArguments, 'prompt');

    if (parsed) return parsed;
  }

  return undefined;
};

export const finishParsedTranscript = (
  state: TranscriptParseState,
  limit: number,
  submitMode: TerminalChatQuestionSubmitMode = 'tui-menu',
): ParsedTranscript => {
  // Interactive TUI question tools (like Pi's `ask_user_question` extension or Claude's
  // `AskUserQuestion`) stay open in `openTools` until answered; non-blocking prompt tools return
  // immediately and wait for a normal user reply.
  const question =
    findOpenMenuQuestion(state.openTools) ??
    (submitMode === 'prompt' ? findOpenPromptQuestion(state.messages) : undefined);

  const finalized = finalizeTranscript(
    state.messages,
    openToolsToLive(state.openTools, question?.id),
    limit,
  );

  const visibleIds = new Set(finalized.messages.map((msg) => msg.id));
  const pendingImages = state.pendingImages.filter((ref) => visibleIds.has(ref.messageId));

  return {
    ...finalized,
    ...(state.model ? { model: state.model } : {}),
    ...(state.lastModelAtMs ? { lastModelAtMs: state.lastModelAtMs } : {}),
    ...(state.contextTokens !== undefined ? { contextTokens: state.contextTokens } : {}),
    ...(state.contextWindow !== undefined ? { contextWindow: state.contextWindow } : {}),
    ...(state.thinkingLevel ? { thinkingLevel: state.thinkingLevel } : {}),
    ...(state.lastThinkingAtMs ? { lastThinkingAtMs: state.lastThinkingAtMs } : {}),
    ...(question ? { question } : {}),
    ...(pendingImages.length > 0 ? { pendingImages } : {}),
  };
};

const AssistantBlocksSchema = z.catch(
  z.array(
    looseRecord({
      type: LooseTextSchema,
      thinking: LooseTextSchema,
      text: LooseTextSchema,
      id: LooseTextSchema,
      name: LooseTextSchema,
      input: z.optional(z.unknown()),
      arguments: z.optional(z.unknown()),
    }),
  ),
  [],
);

export const parseAssistantBlocks = (
  content: unknown,
  id: string,
  state: TranscriptParseState,
  toolBlockType: 'tool_use' | 'toolCall',
  argsField: 'input' | 'arguments',
) => {
  AssistantBlocksSchema.parse(content).forEach((block, index) => {
    const kind = block.type;

    if (kind === 'thinking') {
      const thought = block.thinking.trim();

      if (thought) recordThought(state, `${id}:thinking:${index}`, thought);

      return;
    }

    if (kind === 'text') {
      const reply = block.text.trim();

      if (reply) state.messages.push({ id: `${id}:text:${index}`, role: 'assistant', text: reply });

      return;
    }

    if (kind === toolBlockType) {
      const callId = block.id || `${id}:call:${index}`;
      const name = normalizeToolName(block.name || 'tool');
      const rawArgs = block[argsField];
      const record = JsonObjectSchema.safeParse(rawArgs).data;

      const args =
        record && typeof record.pattern === 'string' && record.query === undefined
          ? { ...record, query: record.pattern }
          : rawArgs;

      state.openTools.set(callId, { name, args });
      state.messages.push(toolCallMessage(`${id}:call:${index}`, callId, name, args));
    }
  });
};

type CandidateMeta = {
  id?: string;
  cwd?: string;
  title?: string;
};

type CandidateMetaReader = (filePath: string, mtimeMs: number) => Promise<CandidateMeta>;

const readDirSafe = (dir: string) => readdir(dir, { withFileTypes: true }).catch(() => []);

const META_CACHE_LIMIT = 2048;

export const metaByModification = <T>(read: (filePath: string) => Promise<T>) => {
  const cache = new LRUCache<string, { mtimeMs: number; meta: T }>({ max: META_CACHE_LIMIT });

  return async (filePath: string, mtimeMs: number) => {
    const cached = cache.get(filePath);

    if (cached?.mtimeMs === mtimeMs) return cached.meta;

    const meta = await read(filePath);

    cache.set(filePath, { mtimeMs, meta });

    return meta;
  };
};

const scanProjectDirectory = async (
  root: string,
  directory: string,
  expectedCwd: string | undefined,
  trustDirectoryMatch: boolean,
  readMeta: CandidateMetaReader,
): Promise<TranscriptCandidate[]> => {
  const entries = await readDirSafe(directory);
  const found: TranscriptCandidate[] = [];

  for (const entry of entries) {
    if (!entry.isFile() || !entry.name.endsWith('.jsonl')) continue;

    const safe = await assertSafeTranscriptFile(root, join(directory, entry.name)).catch(
      () => undefined,
    );

    if (!safe) continue;

    const meta = await readMeta(safe.path, safe.mtimeMs).catch((): CandidateMeta => ({}));
    const id = meta.id ?? sanitizeSessionId(basename(entry.name, '.jsonl'));

    if (!id) continue;

    if (expectedCwd && !trustDirectoryMatch && meta.cwd !== expectedCwd) continue;

    if (expectedCwd && meta.cwd && meta.cwd !== expectedCwd) continue;

    found.push({
      id,
      filePath: safe.path,
      cwd: meta.cwd,
      title: meta.title,
      ...(safe.birthtimeMs > 0 ? { createdAt: safe.birthtimeMs } : {}),
      updatedAt: safe.mtimeMs,
    });
  }

  return found;
};

type ProjectDiscoveryOptions = {
  root: string;
  cwd: string | undefined;
  encodeDirectory: (normalizedCwd: string) => string;
  readMeta: CandidateMetaReader;
};

export const selectCandidatesForCwd = (
  all: readonly TranscriptCandidate[],
  cwd: string | undefined,
  max: number,
): TranscriptCandidate[] => {
  if (!cwd) return all.slice(0, max);

  const expectedCwd = normalizeCwd(cwd);
  const matched = all.filter((candidate) => candidate.cwd === expectedCwd);

  return (matched.length > 0 ? matched : all).slice(0, max);
};

export const discoverProjectJsonls = async ({
  root,
  cwd,
  encodeDirectory,
  readMeta,
}: ProjectDiscoveryOptions): Promise<TranscriptCandidate[]> => {
  const expectedCwd = cwd ? normalizeCwd(cwd) : undefined;

  if (expectedCwd) {
    const direct = await scanProjectDirectory(
      root,
      join(root, encodeDirectory(expectedCwd)),
      expectedCwd,
      true,
      readMeta,
    );

    if (direct.length > 0) {
      return direct.toSorted((a, b) => b.updatedAt - a.updatedAt).slice(0, MAX_CANDIDATES);
    }
  }

  const dirs = (await readDirSafe(root))
    .filter((entry) => entry.isDirectory())
    .slice(0, MAX_PROJECT_DIRS);

  const results = await Promise.all(
    dirs.map((dir) =>
      scanProjectDirectory(root, join(root, dir.name), expectedCwd, false, readMeta),
    ),
  );

  return results
    .flat()
    .toSorted((a, b) => b.updatedAt - a.updatedAt)
    .slice(0, MAX_CANDIDATES);
};

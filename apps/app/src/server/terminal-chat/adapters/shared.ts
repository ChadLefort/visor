import { Database } from 'bun:sqlite';
import { readdir, readFile, stat } from 'node:fs/promises';
import { basename, join } from 'node:path';

import { isRecord, type Raw, text } from '@visor/shared/json-shape';
import type {
  TerminalChatQuestion,
  TerminalChatQuestionSubmitMode,
} from '@visor/shared/terminal-chat';
import { TOOL_NAMES } from '@visor/shared/tool-catalog';
import { type Message, type ThinkingLevel, ThinkingLevelSchema } from '@visor/shared/types';

import type { PendingLocalImage } from '../images';
import {
  finalizeTranscript,
  normalizeCwd,
  normalizeToolName,
  type OpenTool,
  openToolsToLive,
  parseQuestionInput,
  sanitizeSessionId,
  toolCallMessage,
} from '../normalize';
import { assertSafeTranscriptFile } from '../safe-fs';
import type { ParsedTranscript, TranscriptCandidate } from './types';

const MAX_PROJECT_DIRS = 40;
const MAX_CANDIDATES = 30;

export type TranscriptParseState = {
  messages: Message[];
  openTools: Map<string, OpenTool>;
  pendingImages: PendingLocalImage[];
  thinking?: string;
  thinkingLevel?: ThinkingLevel;
  model?: string;
  lastModelAtMs?: number;
  contextTokens?: number;
  contextWindow?: number;
};

/** What a harness's own settings file sets, as of when it last changed. */
export type LiveSettings = { model?: string; thinkingLevel?: ThinkingLevel; mtimeMs: number };

type SettingsFields = { model?: string; thinkingLevel?: unknown };

export const positiveNumber = (value: unknown): number =>
  typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : 0;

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

/** Opens a SQLite database readonly, preferring live WAL reads and falling back to immutable mode. */
export const openReadonlySqlite = (dbPath: string): Database | undefined => {
  try {
    return new Database(dbPath, { readonly: true });
  } catch {
    try {
      return new Database(`file:${encodeURI(dbPath)}?mode=ro&immutable=1`, { readonly: true });
    } catch {
      return undefined;
    }
  }
};

/** A harness's settings file, read once; a missing one, or one caught mid-write, reads as unset. */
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

/** A JSON settings file's `model`, and its thinking level under `levelField` where it keeps one. */
export const jsonSettings =
  (levelField?: string) =>
  (raw: string): SettingsFields => {
    const parsed: unknown = JSON.parse(raw);

    if (!isRecord(parsed)) return {};

    return {
      model: text(parsed.model),
      ...(levelField ? { thinkingLevel: parsed[levelField] } : {}),
    };
  };

/**
 * The settings' model stands in when the transcript names none, or replaces it when the settings
 * changed after the transcript's last timed model. The settings' level is the one a session starts
 * at, until the session sets its own.
 */
export const applyLiveSettings = (
  parsed: ParsedTranscript,
  live: LiveSettings | undefined,
): ParsedTranscript => {
  if (!live) return parsed;

  const lastModelAtMs = parsed.lastModelAtMs ?? 0;
  const newer = !parsed.model || (lastModelAtMs > 0 && live.mtimeMs > lastModelAtMs);
  const model = live.model && newer ? live.model : parsed.model;
  const thinkingLevel = parsed.thinkingLevel ?? live.thinkingLevel;

  return { ...parsed, ...(model ? { model } : {}), ...(thinkingLevel ? { thinkingLevel } : {}) };
};

/** A thought the agent showed, kept in its place in the transcript and as its latest. */
export const recordThought = (state: TranscriptParseState, id: string, thought: string) => {
  state.thinking = thought;
  state.messages.push({ id, role: 'assistant', text: '', thinking: thought });
};

/** A thinking level the transcript names; one Visor doesn't know, like `auto`, reads as unknown. */
export const recordThinkingLevel = (state: TranscriptParseState, value: unknown) => {
  if (typeof value !== 'string') return;

  state.thinkingLevel = ThinkingLevelSchema.safeParse(value).data;
};

export const createParseState = (): TranscriptParseState => ({
  messages: [],
  openTools: new Map(),
  pendingImages: [],
});

const findOpenMenuQuestion = (
  openTools: ReadonlyMap<string, OpenTool>,
): TerminalChatQuestion | undefined => {
  for (const [callId, tool] of [...openTools.entries()].reverse()) {
    if (tool.name !== TOOL_NAMES.ask_question) continue;

    const parsed = parseQuestionInput(callId, tool.args, 'tui-menu');

    if (parsed) return parsed;
  }

  return undefined;
};

// Pi's `ask_user_question` extension answers inside its own call, and its result says so.
const ANSWERED = /User has answered your questions|User declined to answer questions/;

const findOpenPromptQuestion = (messages: readonly Message[]): TerminalChatQuestion | undefined => {
  const settledIds = new Set(
    messages
      .filter(
        (msg) =>
          msg.toolPhase === 'result' &&
          msg.toolCallId &&
          (msg.error === true || ANSWERED.test(msg.text ?? '')),
      )
      .map((msg) => msg.toolCallId!),
  );

  for (let index = messages.length - 1; index >= 0; index -= 1) {
    const msg = messages[index]!;

    if (msg.role === 'user') return undefined;

    if (msg.toolName !== TOOL_NAMES.ask_question || msg.toolPhase !== 'call') continue;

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
    ...(state.thinking ? { thinking: state.thinking } : {}),
    ...(state.thinkingLevel ? { thinkingLevel: state.thinkingLevel } : {}),
    ...(question ? { question } : {}),
    ...(pendingImages.length > 0 ? { pendingImages } : {}),
  };
};

export const parseAssistantBlocks = (
  msg: Raw,
  id: string,
  state: TranscriptParseState,
  toolBlockType: 'tool_use' | 'toolCall',
  argsField: 'input' | 'arguments',
) => {
  if (!Array.isArray(msg.content)) return;

  msg.content.forEach((block, index) => {
    if (!isRecord(block)) return;

    const kind = text(block.type);

    if (kind === 'thinking') {
      const thought = text(block.thinking).trim();

      if (thought) recordThought(state, `${id}:thinking:${index}`, thought);

      return;
    }

    if (kind === 'text') {
      const reply = text(block.text).trim();

      if (reply) state.messages.push({ id: `${id}:text:${index}`, role: 'assistant', text: reply });

      return;
    }

    if (kind === toolBlockType) {
      const callId = text(block.id) || `${id}:call:${index}`;
      const name = normalizeToolName(text(block.name) || 'tool');
      const rawArgs = block[argsField];

      const args =
        isRecord(rawArgs) && typeof rawArgs.pattern === 'string' && rawArgs.query === undefined
          ? { ...rawArgs, query: rawArgs.pattern }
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

const META_CACHE_LIMIT = 2_048;

/**
 * Reads a transcript's metadata again only once the file has changed, since discovery runs on
 * every refresh and a waiting pane refreshes each second.
 */
export const metaByModification = <T>(read: (filePath: string) => Promise<T>) => {
  const cache = new Map<string, { mtimeMs: number; meta: T }>();

  return async (filePath: string, mtimeMs: number) => {
    const cached = cache.get(filePath);

    if (cached?.mtimeMs === mtimeMs) return cached.meta;

    const meta = await read(filePath);

    cache.delete(filePath);
    cache.set(filePath, { mtimeMs, meta });

    const [oldest] = cache.keys();

    if (cache.size > META_CACHE_LIMIT && oldest !== undefined) cache.delete(oldest);

    return meta;
  };
};

const scanProjectFolder = async (
  root: string,
  folder: string,
  expectedCwd: string | undefined,
  trustFolderMatch: boolean,
  readMeta: CandidateMetaReader,
): Promise<TranscriptCandidate[]> => {
  const entries = await readDirSafe(folder);
  const found: TranscriptCandidate[] = [];

  for (const entry of entries) {
    if (!entry.isFile() || !entry.name.endsWith('.jsonl')) continue;

    const safe = await assertSafeTranscriptFile(root, join(folder, entry.name)).catch(
      () => undefined,
    );

    if (!safe) continue;

    const meta = await readMeta(safe.path, safe.mtimeMs).catch((): CandidateMeta => ({}));
    const id = meta.id ?? sanitizeSessionId(basename(entry.name, '.jsonl'));

    if (!id) continue;

    if (expectedCwd && !trustFolderMatch && meta.cwd !== expectedCwd) continue;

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
  encodeFolder: (normalizedCwd: string) => string;
  /** From `metaByModification`, so unchanged transcripts aren't read again. */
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
  encodeFolder,
  readMeta,
}: ProjectDiscoveryOptions): Promise<TranscriptCandidate[]> => {
  const expectedCwd = cwd ? normalizeCwd(cwd) : undefined;

  if (expectedCwd) {
    const direct = await scanProjectFolder(
      root,
      join(root, encodeFolder(expectedCwd)),
      expectedCwd,
      true,
      readMeta,
    );

    if (direct.length > 0)
      return direct.toSorted((a, b) => b.updatedAt - a.updatedAt).slice(0, MAX_CANDIDATES);
  }

  const dirs = (await readDirSafe(root))
    .filter((entry) => entry.isDirectory())
    .slice(0, MAX_PROJECT_DIRS);

  const results = await Promise.all(
    dirs.map((dir) => scanProjectFolder(root, join(root, dir.name), expectedCwd, false, readMeta)),
  );

  return results
    .flat()
    .toSorted((a, b) => b.updatedAt - a.updatedAt)
    .slice(0, MAX_CANDIDATES);
};

import { readdir, realpath } from 'node:fs/promises';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  JsonObjectSchema,
  LooseFlagSchema,
  looseList,
  LooseTextSchema,
  ObjectOrEmptySchema,
} from '@visor/shared/wire';
import * as z from 'zod/mini';

import { parseLsofPaths, readProcessLsof } from '../match';
import {
  cleanUserText,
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
import { assertSafeTranscriptFile } from '../safe-fs';
import {
  antigravityConversationDbPath,
  readAntigravityConversationErrors,
} from './antigravity-errors';
import type { AntigravityErrorStep } from './antigravity-errors';
import {
  applyLiveSettings,
  createParseState,
  finishParsedTranscript,
  jsonSettings,
  metaByModification,
  openReadonlySqlite,
  readLiveSettings,
  recordModel,
  recordThought,
  selectCandidatesForCwd,
  TokenCountSchema,
} from './shared';
import type { LiveSettings, TranscriptParseState } from './shared';
import type {
  ParsedTranscript,
  SubagentListing,
  TranscriptAdapter,
  TranscriptCandidate,
  TranscriptEnrichContext,
  TranscriptSubagent,
} from './types';

const MAX_CONVERSATIONS = 40;
const MAX_CANDIDATES = 25;
const HEAD_SCAN_BYTES = 65_536;

const antigravityDir = (home: string) => join(home, '.gemini', 'antigravity-cli');
const antigravityRoot = (home: string) => join(antigravityDir(home), 'brain');
const antigravitySettingsPath = (home: string) => join(antigravityDir(home), 'settings.json');
const summariesPath = (home: string) => join(antigravityDir(home), 'conversation_summaries.db');

const transcriptPath = (root: string, id: string) =>
  join(root, id, '.system_generated', 'logs', 'transcript.jsonl');

type SummaryRow = {
  conversation_id: string;
  title: string;
  workspace_uris: string;
  parent_conversation_id: string;
  nesting_depth: number;
};

type ConversationSummary = {
  title?: string;
  cwd?: string;
  isSubagent: boolean;
};

const ToolCallsSchema = z.catch(z.optional(z.array(z.unknown())), undefined);

const PLANNER_FIELDS = {
  model: LooseTextSchema,
  input_tokens: TokenCountSchema,
  cache_read_tokens: TokenCountSchema,
  thinking: LooseTextSchema,
  response: LooseTextSchema,
  tool_calls: ToolCallsSchema,
};

const WORKSPACE_FIELDS = {
  cwd: LooseTextSchema,
  workspace: LooseTextSchema,
  active_workspaces: z.optional(z.unknown()),
};

const AntigravityEntrySchema = z.object({
  ...PLANNER_FIELDS,
  ...WORKSPACE_FIELDS,
  type: LooseTextSchema,
  step_type: LooseTextSchema,
  step_index: z.catch(z.optional(z.int()), undefined),
  content: LooseTextSchema,
  text: LooseTextSchema,
  user_input: looseRecord({
    items: looseList(looseRecord({ text: LooseTextSchema })),
  }),
  payload: looseRecord({ content: z.optional(z.unknown()), text: LooseTextSchema }),
  metadata: looseRecord(WORKSPACE_FIELDS),
  media: looseList(
    looseRecord({
      uri: LooseTextSchema,
      path: LooseTextSchema,
      mime_type: LooseTextSchema,
      mimeType: LooseTextSchema,
    }),
  ),
  created_at: z.optional(z.unknown()),
  cache_creation_tokens: TokenCountSchema,
  planner_response: looseRecord({ ...PLANNER_FIELDS, modified_response: LooseTextSchema }),
  tool_call_id: LooseTextSchema,
  id: LooseTextSchema,
  name: LooseTextSchema,
  output: LooseTextSchema,
  result: z.optional(z.unknown()),
  error: LooseFlagSchema,
});

type AntigravityEntry = z.output<typeof AntigravityEntrySchema>;

const ToolCallSchema = z.object({
  id: LooseTextSchema,
  name: LooseTextSchema,
  args: z.optional(z.unknown()),
  arguments: z.optional(z.unknown()),
});

const StepsSchema = looseList(z.unknown());

const StepSchema = z.object({ status: LooseTextSchema, title: LooseTextSchema });

const McpCallSchema = z.object({
  ServerName: LooseTextSchema,
  ToolName: LooseTextSchema,
  Arguments: ObjectOrEmptySchema,
});

const parseWorkspaceUri = (raw: string): string | undefined => {
  try {
    const parsed: unknown = JSON.parse(raw);

    if (!Array.isArray(parsed)) return undefined;

    for (const item of parsed) {
      if (typeof item !== 'string' || !item.trim()) continue;

      const trimmed = item.trim();

      if (trimmed.startsWith('file://')) return normalizeCwd(fileURLToPath(trimmed));

      if (trimmed.startsWith('/')) return normalizeCwd(trimmed);
    }
  } catch {
    return undefined;
  }

  return undefined;
};

const readConversationSummaries = (home: string): Map<string, ConversationSummary> => {
  const summaries = new Map<string, ConversationSummary>();
  const db = openReadonlySqlite(summariesPath(home));

  if (!db) return summaries;

  try {
    const rows = db
      .query<SummaryRow, []>(
        'SELECT conversation_id, title, workspace_uris, parent_conversation_id, nesting_depth FROM conversation_summaries',
      )
      .all();

    for (const row of rows) {
      const id = sanitizeSessionId(row.conversation_id);

      if (!id) continue;

      summaries.set(id, {
        title: trimTitle(row.title),
        cwd: parseWorkspaceUri(row.workspace_uris),
        isSubagent: row.parent_conversation_id.trim().length > 0 || row.nesting_depth > 0,
      });
    }
  } catch {
    return summaries;
  } finally {
    db.close();
  }

  return summaries;
};

const entryKind = (entry: AntigravityEntry) => entry.type || entry.step_type;

const extractRawUserText = (entry: AntigravityEntry): string => {
  const direct = entry.content || entry.text;

  if (direct.trim()) return direct.trim();

  const joined = entry.user_input.items
    .map((item) => item.text)
    .filter(Boolean)
    .join('\n')
    .trim();

  if (joined) return joined;

  return extractTextBlocks(entry.payload.content) || entry.payload.text.trim();
};

const extractEntryCwd = (entry: AntigravityEntry): string | undefined => {
  const direct = entry.cwd || entry.workspace;

  if (direct) return normalizeCwd(direct);

  const meta = entry.metadata;
  const metaCwd = meta.cwd || meta.workspace;

  if (metaCwd) return normalizeCwd(metaCwd);

  const workspaces = entry.active_workspaces ?? meta.active_workspaces;

  if (Array.isArray(workspaces) && typeof workspaces[0] === 'string' && workspaces[0]) {
    return normalizeCwd(workspaces[0]);
  }

  return undefined;
};

const antigravityMeta = async (filePath: string) => {
  const head = await readHeadLines(filePath, AntigravityEntrySchema, HEAD_SCAN_BYTES);
  let cwd: string | undefined;
  let title: string | undefined;
  let hasUserInput = false;

  for (const entry of head) {
    if (!cwd) cwd = extractEntryCwd(entry);

    if (entryKind(entry) === 'USER_INPUT') {
      hasUserInput = true;

      if (!title) title = trimTitle(cleanUserText(extractRawUserText(entry)));
    }
  }

  return { cwd, title, hasUserInput };
};

const listTranscripts = async (root: string, summaries: Map<string, ConversationSummary>) => {
  const dirs = (await readdir(root, { withFileTypes: true }).catch(() => [])).filter((entry) =>
    entry.isDirectory(),
  );

  const files: {
    id: string;
    filePath: string;
    mtimeMs: number;
    birthtimeMs: number;
    summary?: ConversationSummary;
  }[] = [];

  for (const dir of dirs) {
    const id = sanitizeSessionId(dir.name);

    if (!id) continue;

    const summary = summaries.get(id);

    if (summary?.isSubagent) continue;

    const safe = await assertSafeTranscriptFile(root, transcriptPath(root, dir.name)).catch(
      () => undefined,
    );

    if (!safe) continue;

    files.push({
      id,
      filePath: safe.path,
      mtimeMs: safe.mtimeMs,
      birthtimeMs: safe.birthtimeMs,
      summary,
    });
  }

  return files;
};

const discoverAntigravity = async (
  cwd: string | undefined,
  home: string,
): Promise<TranscriptCandidate[]> => {
  const root = antigravityRoot(home);
  const files = await listTranscripts(root, readConversationSummaries(home));
  const recent = files.toSorted((a, b) => b.mtimeMs - a.mtimeMs).slice(0, MAX_CONVERSATIONS);
  const all: TranscriptCandidate[] = [];

  for (const item of recent) {
    const meta = await antigravityMeta(item.filePath).catch(() => ({
      cwd: undefined,
      title: undefined,
      hasUserInput: false,
    }));

    if (!meta.hasUserInput && !item.summary?.title) continue;

    all.push({
      id: item.id,
      filePath: item.filePath,
      cwd: item.summary?.cwd ?? meta.cwd,
      title: item.summary?.title ?? meta.title,
      ...(item.birthtimeMs > 0 ? { createdAt: item.birthtimeMs } : {}),
      updatedAt: item.mtimeMs,
    });
  }

  return selectCandidatesForCwd(all, cwd, MAX_CANDIDATES);
};

const ARG_ALIASES: Record<string, string> = {
  Path: 'path',
  CommandLine: 'command',
  Target: 'old_string',
  Replacement: 'new_string',
  Content: 'content',
  Query: 'query',
  StartLine: 'offset',
  Prompt: 'prompt',
  Message: 'prompt',
  Url: 'url',
  Uri: 'url',
};

// Antigravity compact transcripts JSON-encode individual tool arg values as strings (`"\"/path\""`).
const unwrapArgValue = (value: unknown): unknown => {
  if (typeof value !== 'string') return value;

  const trimmed = value.trim();

  if (
    (trimmed.startsWith('"') && trimmed.endsWith('"')) ||
    trimmed.startsWith('{') ||
    trimmed.startsWith('[') ||
    trimmed === 'true' ||
    trimmed === 'false'
  ) {
    try {
      return JSON.parse(trimmed);
    } catch {
      return value;
    }
  }

  return value;
};

const summarizeSteps = (steps: unknown): string | undefined => {
  const valid = StepsSchema.parse(steps).flatMap((step) => {
    const parsed = StepSchema.safeParse(step);

    return parsed.success ? [parsed.data] : [];
  });

  if (valid.length === 0) return undefined;

  const done = valid.filter((step) => step.status === 'done').length;
  const active = valid.find((step) => step.status === 'in_progress');
  const activeTitle = active ? active.title.trim() : '';

  return activeTitle ? `${done}/${valid.length} · ${activeTitle}` : `${done}/${valid.length} done`;
};

const normalizeAntigravityCall = (
  rawName: string,
  rawArgs: unknown,
): { name: string; args: unknown } => {
  const parsed = JsonObjectSchema.safeParse(rawArgs);

  if (!parsed.success) return { name: normalizeToolName(rawName), args: rawArgs ?? {} };

  const unwrapped: Record<string, unknown> = {};

  for (const [key, value] of Object.entries(parsed.data)) unwrapped[key] = unwrapArgValue(value);

  if (rawName === 'call_mcp_tool') {
    const mcp = McpCallSchema.parse(unwrapped);
    const server = mcp.ServerName.trim();
    const tool = mcp.ToolName.trim();

    if (server && tool) return { name: `mcp__${server}__${tool}`, args: mcp.Arguments };
  }

  const out: Record<string, unknown> = {};

  for (const [key, value] of Object.entries(unwrapped)) {
    const alias = (Object.hasOwn(ARG_ALIASES, key) ? ARG_ALIASES[key] : undefined) ?? key;

    out[alias] = value;
  }

  if (rawName === 'update_steps' && out.prompt === undefined) {
    const summary = summarizeSteps(out.steps);

    if (summary) out.prompt = summary;
  }

  if (rawName === 'invoke_subagent' && typeof out.Role === 'string' && out.Role.trim()) {
    out.prompt = out.Role.trim();
  }

  return { name: normalizeToolName(rawName), args: out };
};

const collectMediaRefs = (
  entry: AntigravityEntry,
  messageId: string,
  state: TranscriptParseState,
) => {
  let added = 0;

  for (const item of entry.media) {
    const uri = item.uri || item.path;

    if (!uri) continue;

    const mimeType = item.mime_type || item.mimeType || undefined;

    state.pendingImages.push({ messageId, uri, mimeType });
    added += 1;
  }

  return added;
};

const handlePlannerResponse = (
  entry: AntigravityEntry,
  id: string,
  state: TranscriptParseState,
) => {
  const nested = entry.planner_response;

  recordModel(state, entry.model || nested.model, entry.created_at);

  const tokens =
    entry.input_tokens +
    entry.cache_read_tokens +
    entry.cache_creation_tokens +
    nested.input_tokens +
    nested.cache_read_tokens;

  if (tokens > 0) state.contextTokens = tokens;

  const thought = (entry.thinking || nested.thinking).trim();

  if (thought) recordThought(state, `${id}:thinking`, thought);

  const reply = (
    entry.content ||
    entry.response ||
    nested.modified_response ||
    nested.response
  ).trim();

  if (reply) state.messages.push({ id: `${id}:text`, role: 'assistant', text: reply });

  const calls = entry.tool_calls ?? nested.tool_calls ?? [];

  calls.forEach((raw, index) => {
    const rawCall = ToolCallSchema.safeParse(raw).data;

    if (!rawCall) return;

    const callId = rawCall.id || `${id}:call:${index}`;
    const rawName = rawCall.name || 'tool';
    const { name, args } = normalizeAntigravityCall(rawName, rawCall.args ?? rawCall.arguments);

    state.openTools.set(callId, { name, args });
    state.messages.push(toolCallMessage(`${id}:call:${index}`, callId, name, args));
  });
};

const handleToolResult = (entry: AntigravityEntry, id: string, state: TranscriptParseState) => {
  const callId = entry.tool_call_id || entry.id || id;
  const open = state.openTools.get(callId);

  state.openTools.delete(callId);

  const name = normalizeToolName(entry.name || open?.name || 'tool');

  const output =
    entry.output ||
    entry.content ||
    (entry.result !== undefined ? JSON.stringify(entry.result) : '');

  state.messages.push(toolResultMessage(id, callId, name, output, entry.error));
};

const TIMESTAMP_PREFIX = /^(?:Created At: [^\n]+\n)?(?:Completed At: [^\n]+\n)?/;

// Antigravity compact transcripts record completed tool executions as sequential `GENERIC` steps.
const handleGenericResult = (entry: AntigravityEntry, id: string, state: TranscriptParseState) => {
  const first = state.openTools.entries().next();

  if (first.done) return;

  const [callId, open] = first.value;

  state.openTools.delete(callId);

  const rawOutput = entry.content || entry.output;
  const output = rawOutput.replace(TIMESTAMP_PREFIX, '').trim();

  state.messages.push(toolResultMessage(id, callId, open.name, output, entry.error));
};

export type AntigravityParseExtras = {
  errors?: readonly AntigravityErrorStep[];
  settingsModel?: LiveSettings;
};

const emitErrorStep = (errorStep: AntigravityErrorStep, state: TranscriptParseState) => {
  state.messages.push({
    id: `agy-error-${errorStep.idx}`,
    role: 'system',
    text: errorStep.text,
    error: true,
  });
};

export const parseAntigravityTranscript = (
  raw: string,
  limit: number,
  extras?: AntigravityParseExtras,
): ParsedTranscript => {
  const state = createParseState();
  const entries = parseJsonLines(raw, AntigravityEntrySchema);

  const firstStep = entries
    .map((entry) => entry.step_index)
    .find((step): step is number => step !== undefined);

  const pendingErrors = (extras?.errors ?? []).filter(
    (errorStep) => firstStep === undefined || errorStep.idx >= firstStep,
  );

  let errorCursor = 0;

  const flushErrorsBefore = (stepIndex: number) => {
    while (errorCursor < pendingErrors.length) {
      const errorStep = pendingErrors[errorCursor];

      if (!errorStep || errorStep.idx >= stepIndex) break;

      emitErrorStep(errorStep, state);
      errorCursor += 1;
    }
  };

  entries.forEach((entry, index) => {
    const stepIndex = entry.step_index;

    if (stepIndex !== undefined) flushErrorsBefore(stepIndex);

    const id = `agy-${index}`;
    const kind = entryKind(entry);

    if (kind === 'USER_INPUT') {
      const userText = cleanUserText(extractRawUserText(entry));
      const mediaCount = collectMediaRefs(entry, id, state);

      if (userText || mediaCount > 0) {
        state.openTools.clear();
        state.messages.push({ id, role: 'user', text: userText });
      }

      return;
    }

    if (kind === 'PLANNER_RESPONSE') handlePlannerResponse(entry, id, state);
    else if (kind === 'TOOL_RESULT' || kind === 'tool_result') handleToolResult(entry, id, state);
    else if (kind === 'GENERIC') handleGenericResult(entry, id, state);
  });

  for (const errorStep of pendingErrors.slice(errorCursor)) {
    emitErrorStep(errorStep, state);
  }

  // `/model` updates settings.json immediately without writing a PLANNER_RESPONSE until the next turn.
  return applyLiveSettings(finishParsedTranscript(state, limit), extras?.settingsModel);
};

const extraAntigravityWatchPaths = (sessionId: string | null, home: string): string[] => {
  const paths = [antigravitySettingsPath(home)];
  const safeId = sessionId ? sanitizeSessionId(sessionId) : undefined;

  if (safeId) {
    const dbPath = antigravityConversationDbPath(antigravityDir(home), safeId);

    paths.push(dbPath, `${dbPath}-wal`);
  }

  return paths;
};

const enrichAntigravity = async (
  parsed: ParsedTranscript,
  context: TranscriptEnrichContext,
): Promise<ParsedTranscript> => {
  const settingsModel = await readLiveSettings(
    antigravitySettingsPath(context.home),
    jsonSettings(),
  );

  const errors = context.sessionId
    ? readAntigravityConversationErrors(antigravityDir(context.home), context.sessionId)
    : [];

  if (errors.length === 0) return applyLiveSettings(parsed, settingsModel);

  return parseAntigravityTranscript(context.raw, context.limit, { errors, settingsModel });
};

type ChildRow = {
  conversation_id: string;
  title: string;
  agent_name: string;
  status: string;
  killed: number;
};

const RUNNING_STATUSES = new Set([
  'CASCADE_RUN_STATUS_RUNNING',
  'CASCADE_RUN_STATUS_BUSY',
  'CASCADE_RUN_STATUS_CANCELING',
]);

const readChildRows = (home: string, parentId: string): ChildRow[] => {
  const db = openReadonlySqlite(summariesPath(home));

  if (!db) return [];

  try {
    return db
      .query<ChildRow, [string]>(
        'SELECT conversation_id, title, agent_name, status, killed FROM conversation_summaries WHERE parent_conversation_id = ?',
      )
      .all(parentId);
  } catch {
    return [];
  } finally {
    db.close();
  }
};

const subagentMeta = metaByModification(antigravityMeta);

const readSubagent = async (
  root: string,
  row: ChildRow,
): Promise<TranscriptSubagent | undefined> => {
  const id = sanitizeSessionId(row.conversation_id);

  if (!id) return undefined;

  const safe = await assertSafeTranscriptFile(root, transcriptPath(root, id));
  // A subagent's summary has no title, so what it was asked comes from its first input.
  const description = trimTitle(row.title) ?? (await subagentMeta(safe.path, safe.mtimeMs)).title;

  return {
    id,
    filePath: safe.path,
    name: row.agent_name.trim() || 'Subagent',
    ...(description ? { description } : {}),
    state: RUNNING_STATUSES.has(row.status) && !row.killed ? 'running' : 'done',
    ...(safe.birthtimeMs > 0 ? { createdAt: safe.birthtimeMs } : {}),
    updatedAt: safe.mtimeMs,
  };
};

const listAntigravitySubagents = async (
  session: TranscriptCandidate,
  home: string,
): Promise<SubagentListing> => {
  const root = antigravityRoot(home);

  const agents = await Promise.all(
    readChildRows(home, session.id).map((row) => readSubagent(root, row).catch(() => undefined)),
  );

  return {
    agents: agents.filter((agent): agent is TranscriptSubagent => agent !== undefined),
    watchPaths: [summariesPath(home), `${summariesPath(home)}-wal`],
  };
};

const MASKED_LSOF_NAME = 'nno more information';
const CONVERSATION_DB_FILE = /^([^.].*)\.db(?:-(?:wal|shm))?$/;

const onlyId = (ids: ReadonlySet<string>) => (ids.size === 1 ? [...ids][0] : undefined);

const addValidId = (ids: Set<string>, raw: string) => {
  if (raw.startsWith('.')) return;

  const id = sanitizeSessionId(raw);

  if (id) ids.add(id);
};

const recordOpenPath = (
  canonicalDir: string,
  filePath: string,
  presenceIds: Set<string>,
  conversationIds: Set<string>,
  brainIds: Set<string>,
) => {
  const parts = relative(canonicalDir, filePath).split('/');
  const [bucket, name] = parts;

  if (!name) return;

  if (bucket === 'presence' && parts.length === 2 && name.endsWith('.lock')) {
    addValidId(presenceIds, name.slice(0, -'.lock'.length));
  } else if (bucket === 'conversations' && parts.length === 2) {
    const match = CONVERSATION_DB_FILE.exec(name);

    if (match?.[1]) addValidId(conversationIds, match[1]);
  } else if (bucket === 'brain') {
    addValidId(brainIds, name);
  }
};

export const parseAntigravityOpenFiles = (
  output: string,
  canonicalDir: string,
): string | null | undefined => {
  const paths = parseLsofPaths(output, canonicalDir);
  const presenceIds = new Set<string>();
  const conversationIds = new Set<string>();
  const brainIds = new Set<string>();

  for (const filePath of paths) {
    recordOpenPath(canonicalDir, filePath, presenceIds, conversationIds, brainIds);
  }

  if (presenceIds.size > 0) return onlyId(presenceIds);

  if (conversationIds.size > 0) return onlyId(conversationIds);

  if (brainIds.size > 0) return onlyId(brainIds);

  if (paths.length === 0) return undefined;

  const sawMasked = output.split('\n').some((line) => line.trim() === MASKED_LSOF_NAME);

  return sawMasked ? undefined : null;
};

const antigravityProcessSession = async (
  pid: number,
  home: string,
): Promise<string | null | undefined> => {
  const canonicalDir = await realpath(antigravityDir(home)).catch(() => undefined);

  if (!canonicalDir) return undefined;

  const output = await readProcessLsof(pid);

  return output ? parseAntigravityOpenFiles(output, canonicalDir) : undefined;
};

export const antigravityAdapter: TranscriptAdapter = {
  harness: 'antigravity',
  rootDir: antigravityRoot,
  discover: discoverAntigravity,
  parse: (raw, limit) => parseAntigravityTranscript(raw, limit),
  extraWatchPaths: extraAntigravityWatchPaths,
  enrich: enrichAntigravity,
  subagents: listAntigravitySubagents,
  processSession: antigravityProcessSession,
};

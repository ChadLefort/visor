import type { Database } from 'bun:sqlite';
import { join } from 'node:path';

import { MAX_IMAGES } from '@visor/shared/images/attachments';
import type { ImageAttachment } from '@visor/shared/images/attachments';
import type { TerminalChatModel } from '@visor/shared/terminal/terminal-chat';
import { JsonObjectSchema, LooseFlagSchema, looseList, LooseTextSchema } from '@visor/shared/wire';
import * as z from 'zod/mini';

import { homeDirectory } from '~/server/runtime/home';

import {
  cleanUserText,
  looseRecord,
  normalizeCwd,
  normalizeToolName,
  parseDataUrlImage,
  sanitizeSessionId,
  toolCallMessage,
  toolResultMessage,
  trimTitle,
} from '../normalize';
import {
  applyLiveSettings,
  createParseState,
  finishParsedTranscript,
  openReadonlySqlite,
  qualifyProviderModel,
  readLiveSettings,
  recordModel,
  recordThought,
  selectCandidatesForCwd,
  TokenCountSchema,
} from './shared';
import type { TranscriptParseState } from './shared';
import type {
  ParsedTranscript,
  SessionTranscriptAdapter,
  SubagentListing,
  TranscriptCandidate,
  TranscriptEnrichContext,
  TranscriptSubagent,
} from './types';

const MAX_QUERY_SESSIONS = 60;
const MAX_CANDIDATES = 25;
const MIN_MESSAGE_WINDOW = 200;

const opencodeRoot = (env: NodeJS.ProcessEnv) =>
  join(homeDirectory(env), '.local', 'share', 'opencode');

const opencodeDbPath = (env: NodeJS.ProcessEnv) => join(opencodeRoot(env), 'opencode.db');

const opencodeModelStatePath = (env: NodeJS.ProcessEnv) =>
  join(homeDirectory(env), '.local', 'state', 'opencode', 'model.json');

type SessionRow = {
  id: string;
  directory: string;
  title: string | null;
  time_created: number;
  time_updated: number;
};

type MessageRow = {
  id: string;
  time_created: number;
  data: string;
};

type PartRow = {
  id: string;
  message_id: string;
  time_created: number;
  data: string;
};

const TokensSchema = looseRecord({
  input: TokenCountSchema,
  total: TokenCountSchema,
  cache: looseRecord({ read: TokenCountSchema, write: TokenCountSchema }),
});

const OpenCodeErrorSchema = z.catch(
  z.optional(
    z.object({
      name: LooseTextSchema,
      message: LooseTextSchema,
      data: looseRecord({ message: LooseTextSchema }),
    }),
  ),
  undefined,
);

const PROVIDER_MODEL_FIELDS = { providerID: LooseTextSchema, modelID: LooseTextSchema };

const MessageDataSchema = looseRecord({
  ...PROVIDER_MODEL_FIELDS,
  role: LooseTextSchema,
  agent: LooseTextSchema,
  finish: LooseTextSchema,
  model: looseRecord(PROVIDER_MODEL_FIELDS),
  tokens: TokensSchema,
  error: OpenCodeErrorSchema,
  time: looseRecord({ completed: z.optional(z.unknown()) }),
});

type MessageData = z.output<typeof MessageDataSchema>;

const PartDataSchema = looseRecord({
  type: LooseTextSchema,
  text: LooseTextSchema,
  synthetic: LooseFlagSchema,
  ignored: LooseFlagSchema,
  url: LooseTextSchema,
  callID: LooseTextSchema,
  tool: LooseTextSchema,
  state: looseRecord({
    status: LooseTextSchema,
    input: z.optional(z.unknown()),
    output: LooseTextSchema,
    error: LooseTextSchema,
  }),
  tokens: TokensSchema,
  error: OpenCodeErrorSchema,
});

type PartData = z.output<typeof PartDataSchema>;

const ModelListSchema = looseList(looseRecord(PROVIDER_MODEL_FIELDS));

const ModelStateSchema = looseRecord({ recent: ModelListSchema, favorite: ModelListSchema });

const parseJson = (raw: string): unknown => {
  try {
    return JSON.parse(raw);
  } catch {
    return undefined;
  }
};

const discoverOpenCode = async (
  cwd: string | undefined,
  env: NodeJS.ProcessEnv,
): Promise<TranscriptCandidate[]> => {
  const dbPath = opencodeDbPath(env);
  const db = openReadonlySqlite(dbPath);

  if (!db) return [];

  try {
    const rows = db
      .query<SessionRow, [number]>(
        'SELECT id, directory, title, time_created, time_updated FROM session WHERE parent_id IS NULL AND time_archived IS NULL ORDER BY time_updated DESC LIMIT ?',
      )
      .all(MAX_QUERY_SESSIONS);

    const all: TranscriptCandidate[] = [];

    for (const row of rows) {
      const id = sanitizeSessionId(row.id);

      if (!id) continue;

      const dir = row.directory.trim() ? normalizeCwd(row.directory) : undefined;

      all.push({
        id,
        filePath: dbPath,
        cwd: dir,
        title: trimTitle(row.title ?? undefined),
        ...(row.time_created > 0 ? { createdAt: row.time_created } : {}),
        updatedAt: row.time_updated,
      });
    }

    return selectCandidatesForCwd(all, cwd, MAX_CANDIDATES);
  } catch {
    return [];
  } finally {
    db.close();
  }
};

const extractOpenCodeTokens = (tokens: z.output<typeof TokensSchema>): number =>
  tokens.input + tokens.cache.read + tokens.cache.write || tokens.total;

const extractOpenCodeError = (
  error: z.output<typeof OpenCodeErrorSchema>,
): { name: string; text: string } | undefined => {
  if (!error) return undefined;

  const name = error.name.trim();
  const rawMessage = error.data.message.trim() || error.message.trim();
  const message = rawMessage || name;

  if (!message) return undefined;

  return { name, text: message };
};

const normalizeOpenCodeArgs = (rawArgs: unknown): unknown => {
  const parsed = JsonObjectSchema.safeParse(rawArgs);

  if (!parsed.success) return rawArgs ?? {};

  const out = parsed.data;

  if (typeof out.filePath === 'string' && out.path === undefined) out.path = out.filePath;

  if (typeof out.pattern === 'string' && out.query === undefined) out.query = out.pattern;

  return out;
};

const handleOpenCodeUser = (
  row: MessageRow,
  data: MessageData,
  parts: readonly PartRow[],
  state: TranscriptParseState,
) => {
  recordModel(
    state,
    qualifyProviderModel(data.model.providerID, data.model.modelID),
    row.time_created,
  );

  const chunks: string[] = [];
  const images: ImageAttachment[] = [];

  for (const partRow of parts) {
    const part = PartDataSchema.parse(parseJson(partRow.data));
    const kind = part.type;

    if (kind === 'text' && !part.synthetic && !part.ignored) {
      const value = part.text.trim();

      if (value) chunks.push(value);
    } else if (kind === 'file' && images.length < MAX_IMAGES) {
      const image = parseDataUrlImage(part.url);

      if (image) images.push(image);
    }
  }

  const userText = cleanUserText(chunks.join('\n'));

  if (!userText && images.length === 0) return;

  state.messages.push({
    id: row.id,
    role: 'user',
    text: userText,
    ...(images.length > 0 ? { images } : {}),
  });
};

const handleOpenCodeToolPart = (partRow: PartRow, part: PartData, state: TranscriptParseState) => {
  const callId = part.callID || partRow.id;
  const name = normalizeToolName(part.tool || 'tool');
  const toolState = part.state;
  const { status } = toolState;
  const args = normalizeOpenCodeArgs(toolState.input);

  state.messages.push(toolCallMessage(`${partRow.id}:call`, callId, name, args));

  if (status === 'completed') {
    state.openTools.delete(callId);
    state.messages.push(toolResultMessage(`${partRow.id}:res`, callId, name, toolState.output));

    return;
  }

  if (status === 'error') {
    state.openTools.delete(callId);

    const output = toolState.error || toolState.output || 'Tool failed.';

    state.messages.push(toolResultMessage(`${partRow.id}:res`, callId, name, output, true));

    return;
  }

  state.openTools.set(callId, { name, args });
};

const recordFailure = (
  state: TranscriptParseState,
  id: string,
  failure: NonNullable<ReturnType<typeof extractOpenCodeError>>,
) => {
  const aborted = failure.name === 'MessageAbortedError';

  state.messages.push({
    id: `${id}:${aborted ? 'aborted' : 'error'}`,
    role: 'system',
    text: aborted && failure.text === failure.name ? 'Message aborted.' : failure.text,
    ...(aborted ? {} : { error: true }),
  });
};

const handleOpenCodeAssistant = (
  row: MessageRow,
  data: MessageData,
  parts: readonly PartRow[],
  state: TranscriptParseState,
) => {
  recordModel(state, qualifyProviderModel(data.providerID, data.modelID), row.time_created);

  const messageTokens = extractOpenCodeTokens(data.tokens);

  if (messageTokens > 0) state.contextTokens = messageTokens;

  let pendingRetry: { id: string; text: string } | undefined;

  for (const partRow of parts) {
    const part = PartDataSchema.parse(parseJson(partRow.data));
    const kind = part.type;

    if (kind === 'reasoning') {
      const thought = part.text.trim();

      if (thought) recordThought(state, partRow.id, thought);
    } else if (kind === 'text' && !part.ignored) {
      const reply = part.text.trim();

      if (reply) {
        pendingRetry = undefined;
        state.messages.push({ id: partRow.id, role: 'assistant', text: reply });
      }
    } else if (kind === 'tool') {
      handleOpenCodeToolPart(partRow, part, state);
    } else if (kind === 'step-finish') {
      const tokens = extractOpenCodeTokens(part.tokens);

      if (tokens > 0) state.contextTokens = tokens;
    } else if (kind === 'retry') {
      const retryErr = extractOpenCodeError(part.error);

      if (retryErr) pendingRetry = { id: `${partRow.id}:retry`, text: retryErr.text };
    }
  }

  const finalError = extractOpenCodeError(data.error);

  if (finalError) {
    recordFailure(state, row.id, finalError);

    return;
  }

  if (pendingRetry) {
    state.messages.push({
      id: pendingRetry.id,
      role: 'system',
      text: pendingRetry.text,
      error: true,
    });
  }
};

const readOpenCodeRows = (db: Database, sessionId: string, windowLimit: number) => {
  const total =
    db
      .query<{ count: number }, [string]>(
        'SELECT COUNT(*) as count FROM message WHERE session_id = ?',
      )
      .get(sessionId)?.count ?? 0;

  const messageRows = db
    .query<MessageRow, [string, number]>(
      'SELECT id, time_created, data FROM message WHERE session_id = ? ORDER BY time_created DESC, id DESC LIMIT ?',
    )
    .all(sessionId, windowLimit)
    .reverse();

  const partsByMessage = new Map<string, PartRow[]>();

  if (messageRows.length > 0) {
    const placeholders = messageRows.map(() => '?').join(', ');

    const partRows = db
      .query<PartRow, string[]>(
        `SELECT id, message_id, time_created, data FROM part WHERE session_id = ? AND message_id IN (${placeholders}) ORDER BY time_created ASC, id ASC`,
      )
      .all(sessionId, ...messageRows.map((row) => row.id));

    for (const part of partRows) {
      const list = partsByMessage.get(part.message_id) ?? [];

      list.push(part);
      partsByMessage.set(part.message_id, list);
    }
  }

  return { total, messageRows, partsByMessage };
};

const readOpenCodeSession = async (
  sessionId: string,
  env: NodeJS.ProcessEnv,
  limit: number,
): Promise<ParsedTranscript> => {
  const safeId = sanitizeSessionId(sessionId);

  if (!safeId) return { messages: [], tools: [], hasEarlier: false };

  const db = openReadonlySqlite(opencodeDbPath(env));

  if (!db) return { messages: [], tools: [], hasEarlier: false };

  try {
    const { total, messageRows, partsByMessage } = readOpenCodeRows(
      db,
      safeId,
      Math.max(limit * 4, MIN_MESSAGE_WINDOW),
    );

    const state = createParseState();

    for (const row of messageRows) {
      const data = MessageDataSchema.parse(parseJson(row.data));
      const { role } = data;
      const parts = partsByMessage.get(row.id) ?? [];

      if (role === 'user') handleOpenCodeUser(row, data, parts, state);
      else if (role === 'assistant') handleOpenCodeAssistant(row, data, parts, state);
    }

    const read = finishParsedTranscript(state, limit);

    // OpenCode asks in a form, which moves on from a multi-select with Tab.
    const parsed = read.question
      ? { ...read, question: { ...read.question, submitMode: 'tui-form' as const } }
      : read;

    return total > messageRows.length ? { ...parsed, hasEarlier: true } : parsed;
  } catch {
    return { messages: [], tools: [], hasEarlier: false };
  } finally {
    db.close();
  }
};

export const parseOpenCodeModelState = (raw: string): TerminalChatModel[] => {
  const parsed = ModelStateSchema.parse(parseJson(raw));
  const models: TerminalChatModel[] = [];
  const seen = new Set<string>();

  for (const key of ['recent', 'favorite'] as const) {
    for (const entry of parsed[key]) {
      const provider = entry.providerID.trim();
      const modelId = entry.modelID.trim();
      const id = qualifyProviderModel(provider, modelId);

      if (!id || seen.has(id)) continue;

      seen.add(id);
      models.push({ id, label: modelId || id });
    }
  }

  return models;
};

const extractOpenCodeRecentModel = (raw: string): string | undefined =>
  parseOpenCodeModelState(raw)[0]?.id;

const extraOpenCodeWatchPaths = (_sessionId: string | null, env: NodeJS.ProcessEnv): string[] => {
  const dbPath = opencodeDbPath(env);

  return [dbPath, `${dbPath}-wal`, opencodeModelStatePath(env)];
};

const enrichOpenCode = async (
  parsed: ParsedTranscript,
  context: TranscriptEnrichContext,
): Promise<ParsedTranscript> => {
  const state = await readLiveSettings(opencodeModelStatePath(context.env), (raw) => ({
    model: extractOpenCodeRecentModel(raw),
  }));

  return applyLiveSettings(parsed, state);
};

// OpenCode titles a subagent's session with what it was asked and `(@<agent> subagent)`.
const SUBAGENT_TITLE = /\s*\(@([^)]+) subagent\)$/;

const finished = (latest: MessageData) =>
  latest.role === 'assistant' &&
  latest.time.completed !== undefined &&
  latest.finish !== 'tool-calls';

const toSubagent = (
  dbPath: string,
  row: SessionRow,
  latest: MessageData,
): TranscriptSubagent | undefined => {
  const id = sanitizeSessionId(row.id);

  if (!id) return undefined;

  const title = row.title ?? '';
  const description = trimTitle(title.replace(SUBAGENT_TITLE, ''));

  return {
    id,
    filePath: dbPath,
    name: latest.agent.trim() || SUBAGENT_TITLE.exec(title)?.[1] || 'Subagent',
    ...(description ? { description } : {}),
    state: finished(latest) ? 'done' : 'running',
    ...(row.time_created > 0 ? { createdAt: row.time_created } : {}),
    updatedAt: row.time_updated,
  };
};

const NO_SUBAGENTS: SubagentListing = { agents: [], watchPaths: [] };

const listOpenCodeSubagents = async (
  session: TranscriptCandidate,
  env: NodeJS.ProcessEnv,
): Promise<SubagentListing> => {
  const dbPath = opencodeDbPath(env);
  const db = openReadonlySqlite(dbPath);

  if (!db) return NO_SUBAGENTS;

  try {
    const rows = db
      .query<SessionRow, [string]>(
        'SELECT id, directory, title, time_created, time_updated FROM session WHERE parent_id = ?',
      )
      .all(session.id);

    const latest = db.query<{ data: string }, [string]>(
      'SELECT data FROM message WHERE session_id = ? ORDER BY time_created DESC, id DESC LIMIT 1',
    );

    const agents = rows
      .map((row) =>
        toSubagent(dbPath, row, MessageDataSchema.parse(parseJson(latest.get(row.id)?.data ?? ''))),
      )
      .filter((agent): agent is TranscriptSubagent => agent !== undefined);

    return { ...NO_SUBAGENTS, agents };
  } catch {
    return NO_SUBAGENTS;
  } finally {
    db.close();
  }
};

export const opencodeAdapter: SessionTranscriptAdapter = {
  harness: 'opencode',
  rootDir: opencodeRoot,
  discover: discoverOpenCode,
  readSession: readOpenCodeSession,
  extraWatchPaths: extraOpenCodeWatchPaths,
  enrich: enrichOpenCode,
  subagents: listOpenCodeSubagents,
};

import type { Database } from 'bun:sqlite';
import { join } from 'node:path';

import { type ImageAttachment, MAX_IMAGES } from '@visor/shared/images/attachments';
import { isRecord, type Raw, record, text } from '@visor/shared/json-shape';
import type { TerminalChatModel } from '@visor/shared/terminal-chat';

import {
  cleanUserText,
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
  positiveNumber,
  qualifyProviderModel,
  readLiveSettings,
  recordModel,
  recordThought,
  selectCandidatesForCwd,
  type TranscriptParseState,
} from './shared';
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

const opencodeRoot = (home: string) => join(home, '.local', 'share', 'opencode');
const opencodeDbPath = (home: string) => join(opencodeRoot(home), 'opencode.db');

const opencodeModelStatePath = (home: string) =>
  join(home, '.local', 'state', 'opencode', 'model.json');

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

const parseJsonRecord = (raw: string): Raw => {
  try {
    const parsed: unknown = JSON.parse(raw);

    return isRecord(parsed) ? parsed : {};
  } catch {
    return {};
  }
};

const discoverOpenCode = async (
  cwd: string | undefined,
  home: string,
): Promise<TranscriptCandidate[]> => {
  const dbPath = opencodeDbPath(home);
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

const extractOpenCodeTokens = (rawTokens: unknown): number => {
  const tokens = record(rawTokens);
  const cache = record(tokens.cache);

  return (
    positiveNumber(tokens.input) + positiveNumber(cache.read) + positiveNumber(cache.write) ||
    positiveNumber(tokens.total)
  );
};

const extractOpenCodeError = (rawError: unknown): { name: string; text: string } | undefined => {
  if (!isRecord(rawError)) return undefined;

  const name = text(rawError.name).trim();
  const data = record(rawError.data);
  const rawMessage = text(data.message).trim() || text(rawError.message).trim();
  const message = rawMessage || name;

  if (!message) return undefined;

  return { name, text: message };
};

const normalizeOpenCodeArgs = (rawArgs: unknown): unknown => {
  if (!isRecord(rawArgs)) return rawArgs ?? {};

  const out: Record<string, unknown> = { ...rawArgs };

  if (typeof out.filePath === 'string' && out.path === undefined) out.path = out.filePath;

  if (typeof out.pattern === 'string' && out.query === undefined) out.query = out.pattern;

  return out;
};

const handleOpenCodeUser = (
  row: MessageRow,
  data: Raw,
  parts: readonly PartRow[],
  state: TranscriptParseState,
) => {
  const model = record(data.model);

  recordModel(
    state,
    qualifyProviderModel(text(model.providerID), text(model.modelID)),
    row.time_created,
  );

  const chunks: string[] = [];
  const images: ImageAttachment[] = [];

  for (const partRow of parts) {
    const part = parseJsonRecord(partRow.data);
    const kind = text(part.type);

    if (kind === 'text' && part.synthetic !== true && part.ignored !== true) {
      const value = text(part.text).trim();

      if (value) chunks.push(value);
    } else if (kind === 'file' && images.length < MAX_IMAGES) {
      const image = parseDataUrlImage(text(part.url));

      if (image) images.push(image);
    }
  }

  const userText = cleanUserText(chunks.join('\n'));

  if (!userText && images.length === 0) return;

  state.thinking = undefined;
  state.messages.push({
    id: row.id,
    role: 'user',
    text: userText,
    ...(images.length > 0 ? { images } : {}),
  });
};

const handleOpenCodeToolPart = (partRow: PartRow, part: Raw, state: TranscriptParseState) => {
  const callId = text(part.callID) || partRow.id;
  const name = normalizeToolName(text(part.tool) || 'tool');
  const toolState = record(part.state);
  const status = text(toolState.status);
  const args = normalizeOpenCodeArgs(toolState.input);

  state.messages.push(toolCallMessage(`${partRow.id}:call`, callId, name, args));

  if (status === 'completed') {
    state.openTools.delete(callId);
    state.messages.push(
      toolResultMessage(`${partRow.id}:res`, callId, name, text(toolState.output)),
    );

    return;
  }

  if (status === 'error') {
    state.openTools.delete(callId);

    const output = text(toolState.error) || text(toolState.output) || 'Tool failed.';

    state.messages.push(toolResultMessage(`${partRow.id}:res`, callId, name, output, true));

    return;
  }

  state.openTools.set(callId, { name, args });
};

const handleOpenCodeAssistant = (
  row: MessageRow,
  data: Raw,
  parts: readonly PartRow[],
  state: TranscriptParseState,
) => {
  recordModel(
    state,
    qualifyProviderModel(text(data.providerID), text(data.modelID)),
    row.time_created,
  );

  const messageTokens = extractOpenCodeTokens(data.tokens);

  if (messageTokens > 0) state.contextTokens = messageTokens;

  let pendingRetry: { id: string; text: string } | undefined;

  for (const partRow of parts) {
    const part = parseJsonRecord(partRow.data);
    const kind = text(part.type);

    if (kind === 'reasoning') {
      const thought = text(part.text).trim();

      if (thought) recordThought(state, partRow.id, thought);
    } else if (kind === 'text' && part.ignored !== true) {
      const reply = text(part.text).trim();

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
    state.thinking = undefined;

    const aborted = finalError.name === 'MessageAbortedError';

    state.messages.push({
      id: `${row.id}:${aborted ? 'aborted' : 'error'}`,
      role: 'system',
      text: aborted && finalError.text === finalError.name ? 'Message aborted.' : finalError.text,
      ...(aborted ? {} : { error: true }),
    });

    return;
  }

  if (pendingRetry) {
    state.thinking = undefined;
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
  home: string,
  limit: number,
): Promise<ParsedTranscript> => {
  const safeId = sanitizeSessionId(sessionId);

  if (!safeId) return { messages: [], tools: [], hasEarlier: false };

  const db = openReadonlySqlite(opencodeDbPath(home));

  if (!db) return { messages: [], tools: [], hasEarlier: false };

  try {
    const { total, messageRows, partsByMessage } = readOpenCodeRows(
      db,
      safeId,
      Math.max(limit * 4, MIN_MESSAGE_WINDOW),
    );

    const state = createParseState();

    for (const row of messageRows) {
      const data = parseJsonRecord(row.data);
      const role = text(data.role);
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

/** Parses OpenCode's `~/.local/state/opencode/model.json` into unique `provider/model` entries. */
export const parseOpenCodeModelState = (raw: string): TerminalChatModel[] => {
  const parsed = parseJsonRecord(raw);
  const models: TerminalChatModel[] = [];
  const seen = new Set<string>();

  for (const key of ['recent', 'favorite'] as const) {
    const entries = parsed[key];

    if (!Array.isArray(entries)) continue;

    for (const entry of entries) {
      if (!isRecord(entry)) continue;

      const provider = text(entry.providerID).trim();
      const modelId = text(entry.modelID).trim();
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

const extraOpenCodeWatchPaths = (_sessionId: string | null, home: string): string[] => {
  const dbPath = opencodeDbPath(home);

  return [dbPath, `${dbPath}-wal`, opencodeModelStatePath(home)];
};

const enrichOpenCode = async (
  parsed: ParsedTranscript,
  context: TranscriptEnrichContext,
): Promise<ParsedTranscript> => {
  const state = await readLiveSettings(opencodeModelStatePath(context.home), (raw) => ({
    model: extractOpenCodeRecentModel(raw),
  }));

  return applyLiveSettings(parsed, state);
};

// OpenCode titles a subagent's session with what it was asked and `(@<agent> subagent)`.
const SUBAGENT_TITLE = /\s*\(@([^)]+) subagent\)$/;

const finished = (latest: Raw) =>
  text(latest.role) === 'assistant' &&
  record(latest.time).completed !== undefined &&
  text(latest.finish) !== 'tool-calls';

const toSubagent = (
  dbPath: string,
  row: SessionRow,
  latest: Raw,
): TranscriptSubagent | undefined => {
  const id = sanitizeSessionId(row.id);

  if (!id) return undefined;

  const title = row.title ?? '';
  const description = trimTitle(title.replace(SUBAGENT_TITLE, ''));

  return {
    id,
    filePath: dbPath,
    name: text(latest.agent).trim() || SUBAGENT_TITLE.exec(title)?.[1] || 'Subagent',
    ...(description ? { description } : {}),
    state: finished(latest) ? 'done' : 'running',
    ...(row.time_created > 0 ? { createdAt: row.time_created } : {}),
    updatedAt: row.time_updated,
  };
};

// The database is watched as the session's already.
const NO_SUBAGENTS: SubagentListing = { agents: [], watchPaths: [] };

const listOpenCodeSubagents = async (
  session: TranscriptCandidate,
  home: string,
): Promise<SubagentListing> => {
  const dbPath = opencodeDbPath(home);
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
      .map((row) => toSubagent(dbPath, row, parseJsonRecord(latest.get(row.id)?.data ?? '')))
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

import { readdir } from 'node:fs/promises';
import { join } from 'node:path';

import { isRecord, type Raw, record, text } from '@visor/shared/json-shape';

import {
  extractTextBlocks,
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
import { createParseState, finishParsedTranscript, type TranscriptParseState } from './shared';
import type { ParsedTranscript, TranscriptAdapter, TranscriptCandidate } from './types';

const MAX_CONVERSATIONS = 40;
const MAX_CANDIDATES = 25;

const antigravityRoot = (home: string) => join(home, '.gemini', 'antigravity-cli', 'brain');

const entryKind = (entry: Raw) => text(entry.type) || text(entry.step_type);

const extractUserInputText = (entry: Raw): string => {
  const direct = text(entry.content) || text(entry.text);

  if (direct.trim()) return direct.trim();

  const nested = record(entry.user_input);

  if (Array.isArray(nested.items)) {
    const joined = nested.items
      .map((item) => (isRecord(item) ? text(item.text) : ''))
      .filter(Boolean)
      .join('\n')
      .trim();

    if (joined) return joined;
  }

  return (
    extractTextBlocks(record(entry.payload).content) || text(record(entry.payload).text).trim()
  );
};

const extractEntryCwd = (entry: Raw): string | undefined => {
  const direct = text(entry.cwd) || text(entry.workspace);

  if (direct) return normalizeCwd(direct);

  const meta = record(entry.metadata);
  const metaCwd = text(meta.cwd) || text(meta.workspace);

  if (metaCwd) return normalizeCwd(metaCwd);

  const workspaces = entry.active_workspaces ?? meta.active_workspaces;

  if (Array.isArray(workspaces) && typeof workspaces[0] === 'string' && workspaces[0])
    return normalizeCwd(workspaces[0]);

  return undefined;
};

const antigravityMeta = async (filePath: string) => {
  const head = await readHeadLines(filePath);
  let cwd: string | undefined;
  let title: string | undefined;

  for (const entry of head) {
    if (!cwd) cwd = extractEntryCwd(entry);

    if (!title && entryKind(entry) === 'USER_INPUT') title = trimTitle(extractUserInputText(entry));
  }

  return { cwd, title };
};

const discoverAntigravity = async (
  cwd: string | undefined,
  home: string,
): Promise<TranscriptCandidate[]> => {
  const root = antigravityRoot(home);

  const dirs = (await readdir(root, { withFileTypes: true }).catch(() => []))
    .filter((entry) => entry.isDirectory())
    .slice(0, MAX_CONVERSATIONS);

  const all: TranscriptCandidate[] = [];

  for (const dir of dirs) {
    const id = sanitizeSessionId(dir.name);

    if (!id) continue;

    const filePath = join(root, dir.name, '.system_generated', 'logs', 'transcript.jsonl');
    const safe = await assertSafeTranscriptFile(root, filePath).catch(() => undefined);

    if (!safe) continue;

    const meta = await antigravityMeta(safe.path).catch(() => ({
      cwd: undefined,
      title: undefined,
    }));

    all.push({
      id,
      filePath: safe.path,
      cwd: meta.cwd,
      title: meta.title,
      updatedAt: safe.mtimeMs,
    });
  }

  const sorted = all.toSorted((a, b) => b.updatedAt - a.updatedAt);

  if (!cwd) return sorted.slice(0, MAX_CANDIDATES);

  const expectedCwd = normalizeCwd(cwd);
  const matched = sorted.filter((candidate) => candidate.cwd === expectedCwd);

  return (matched.length > 0 ? matched : sorted).slice(0, MAX_CANDIDATES);
};

const handlePlannerResponse = (entry: Raw, id: string, state: TranscriptParseState) => {
  const nested = record(entry.planner_response);
  const model = text(entry.model) || text(nested.model);

  if (model) state.model = model;

  const thought = (text(entry.thinking) || text(nested.thinking)).trim();

  if (thought) state.thinking = thought;

  const reply = (
    text(entry.content) ||
    text(entry.response) ||
    text(nested.modified_response) ||
    text(nested.response)
  ).trim();

  if (reply) state.messages.push({ id: `${id}:text`, role: 'assistant', text: reply });

  const calls = Array.isArray(entry.tool_calls)
    ? entry.tool_calls
    : Array.isArray(nested.tool_calls)
      ? nested.tool_calls
      : [];

  calls.forEach((rawCall, index) => {
    if (!isRecord(rawCall)) return;

    const callId = text(rawCall.id) || `${id}:call:${index}`;
    const name = normalizeToolName(text(rawCall.name) || 'tool');
    const args = rawCall.args ?? rawCall.arguments ?? {};

    state.openTools.set(callId, { name, args });
    state.messages.push(toolCallMessage(`${id}:call:${index}`, callId, name, args));
  });
};

const handleToolResult = (entry: Raw, id: string, state: TranscriptParseState) => {
  const callId = text(entry.tool_call_id) || text(entry.id) || id;
  const open = state.openTools.get(callId);

  state.openTools.delete(callId);

  const name = normalizeToolName(text(entry.name) || open?.name || 'tool');

  const output =
    text(entry.output) ||
    text(entry.content) ||
    (entry.result !== undefined ? JSON.stringify(entry.result) : '');

  state.messages.push(toolResultMessage(id, callId, name, output, entry.error === true));
};

export const parseAntigravityTranscript = (raw: string, limit: number): ParsedTranscript => {
  const state = createParseState();
  const entries = parseJsonLines(raw);

  entries.forEach((entry, index) => {
    const id = `agy-${index}`;
    const kind = entryKind(entry);

    if (kind === 'USER_INPUT') {
      const userText = extractUserInputText(entry);

      if (userText) {
        state.thinking = undefined;
        state.openTools.clear();
        state.messages.push({ id, role: 'user', text: userText });
      }

      return;
    }

    if (kind === 'PLANNER_RESPONSE') handlePlannerResponse(entry, id, state);
    else if (kind === 'TOOL_RESULT' || kind === 'tool_result') handleToolResult(entry, id, state);
  });

  return finishParsedTranscript(state, limit);
};

export const antigravityAdapter: TranscriptAdapter = {
  harness: 'antigravity',
  rootDir: antigravityRoot,
  discover: discoverAntigravity,
  parse: parseAntigravityTranscript,
};

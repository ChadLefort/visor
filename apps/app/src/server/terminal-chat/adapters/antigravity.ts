import { readdir } from 'node:fs/promises';
import { join } from 'node:path';

import { isRecord, type Raw, record, text } from '@visor/shared/json-shape';

import {
  cleanUserText,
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

const extractRawUserText = (entry: Raw): string => {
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

const extractUserInputText = (entry: Raw): string => cleanUserText(extractRawUserText(entry));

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
  if (!Array.isArray(steps) || steps.length === 0) return undefined;

  const valid = steps.filter(isRecord);

  if (valid.length === 0) return undefined;

  const done = valid.filter((step) => step.status === 'done').length;
  const active = valid.find((step) => step.status === 'in_progress');
  const activeTitle = active ? text(active.title).trim() : '';

  return activeTitle ? `${done}/${valid.length} · ${activeTitle}` : `${done}/${valid.length} done`;
};

const normalizeAntigravityCall = (
  rawName: string,
  rawArgs: unknown,
): { name: string; args: unknown } => {
  if (!isRecord(rawArgs)) return { name: normalizeToolName(rawName), args: rawArgs ?? {} };

  const unwrapped: Record<string, unknown> = {};

  for (const [key, value] of Object.entries(rawArgs)) unwrapped[key] = unwrapArgValue(value);

  if (rawName === 'call_mcp_tool') {
    const server = text(unwrapped.ServerName).trim();
    const tool = text(unwrapped.ToolName).trim();

    if (server && tool) {
      const mcpArgs = isRecord(unwrapped.Arguments) ? unwrapped.Arguments : {};

      return { name: `mcp__${server}__${tool}`, args: mcpArgs };
    }
  }

  const out: Record<string, unknown> = {};

  for (const [key, value] of Object.entries(unwrapped)) {
    const alias = Object.hasOwn(ARG_ALIASES, key) ? ARG_ALIASES[key]! : key;

    out[alias] = value;
  }

  if (rawName === 'update_steps' && out.prompt === undefined) {
    const summary = summarizeSteps(out.steps);

    if (summary) out.prompt = summary;
  }

  if (rawName === 'invoke_subagent' && typeof out.Role === 'string' && out.Role.trim())
    out.prompt = out.Role.trim();

  return { name: normalizeToolName(rawName), args: out };
};

const collectMediaRefs = (entry: Raw, messageId: string, state: TranscriptParseState) => {
  if (!Array.isArray(entry.media)) return 0;

  let added = 0;

  for (const item of entry.media) {
    if (!isRecord(item)) continue;

    const uri = text(item.uri) || text(item.path);

    if (!uri) continue;

    const mimeType = text(item.mime_type) || text(item.mimeType) || undefined;

    state.pendingImages.push({ messageId, uri, mimeType });
    added += 1;
  }

  return added;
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
    const rawName = text(rawCall.name) || 'tool';
    const { name, args } = normalizeAntigravityCall(rawName, rawCall.args ?? rawCall.arguments);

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

const TIMESTAMP_PREFIX = /^(?:Created At: [^\n]+\n)?(?:Completed At: [^\n]+\n)?/;

// Antigravity compact transcripts record completed tool executions as sequential `GENERIC` steps.
const handleGenericResult = (entry: Raw, id: string, state: TranscriptParseState) => {
  const first = state.openTools.entries().next();

  if (first.done) return;

  const [callId, open] = first.value;

  state.openTools.delete(callId);

  const rawOutput = text(entry.content) || text(entry.output);
  const output = rawOutput.replace(TIMESTAMP_PREFIX, '').trim();

  state.messages.push(toolResultMessage(id, callId, open.name, output, entry.error === true));
};

export const parseAntigravityTranscript = (raw: string, limit: number): ParsedTranscript => {
  const state = createParseState();
  const entries = parseJsonLines(raw);

  entries.forEach((entry, index) => {
    const id = `agy-${index}`;
    const kind = entryKind(entry);

    if (kind === 'USER_INPUT') {
      const userText = extractUserInputText(entry);
      const mediaCount = collectMediaRefs(entry, id, state);

      if (userText || mediaCount > 0) {
        state.thinking = undefined;
        state.openTools.clear();
        state.messages.push({ id, role: 'user', text: userText });
      }

      return;
    }

    if (kind === 'PLANNER_RESPONSE') handlePlannerResponse(entry, id, state);
    else if (kind === 'TOOL_RESULT' || kind === 'tool_result') handleToolResult(entry, id, state);
    else if (kind === 'GENERIC') handleGenericResult(entry, id, state);
  });

  return finishParsedTranscript(state, limit);
};

export const antigravityAdapter: TranscriptAdapter = {
  harness: 'antigravity',
  rootDir: antigravityRoot,
  discover: discoverAntigravity,
  parse: parseAntigravityTranscript,
};

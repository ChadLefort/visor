import { readdir, readFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';

import { isRecord, record, text } from '@visor/shared/json-shape';
import type { Raw } from '@visor/shared/json-shape';

import {
  cleanUserText,
  COMMAND_ARGS_TAG,
  COMMAND_NAME_TAG,
  encodePathSegment,
  extractImageBlocks,
  extractTextBlocks,
  LOCAL_STDOUT_TAG,
  normalizeCwd,
  parseJsonLines,
  readHeadLines,
  sanitizeSessionId,
  toolResultMessage,
  trimTitle,
} from '../normalize';
import { assertSafeTranscriptFile, readBoundedTail } from '../safe-fs';
import { claudeScreenQuestion } from './claude-screen';
import {
  applyLiveSettings,
  createParseState,
  discoverProjectJsonls,
  finishParsedTranscript,
  jsonSettings,
  metaByModification,
  parseAssistantBlocks,
  positiveNumber,
  readLiveSettings,
  recordModel,
  recordThinkingLevel,
} from './shared';
import type { TranscriptParseState } from './shared';
import type {
  ParsedTranscript,
  SubagentListing,
  TranscriptAdapter,
  TranscriptCandidate,
  TranscriptEnrichContext,
  TranscriptSubagent,
} from './types';

const claudeDir = (home: string) => join(home, '.claude');
const claudeRoot = (home: string) => join(claudeDir(home), 'projects');
const claudeSettingsPath = (home: string) => join(claudeDir(home), 'settings.json');

const SET_MODEL_PATTERN = /Set model to\s+([^\n]+)/i;
const TASK_SUMMARY_TAG = /<summary>([\s\S]*?)<\/summary>/;

const recordClaudeModel = (model: string, timestamp: unknown, state: TranscriptParseState) => {
  const trimmed = model.trim();

  if (!trimmed || trimmed === '<synthetic>') return;

  recordModel(state, trimmed, timestamp);
};

// `/effort` answers in the transcript like `Set effort level to xhigh (saved as your default…)`.
const SET_EFFORT_PATTERN = /^Set effort level to (\w+)/;

const parseClaudeEffort = (rawText: string) => {
  const stdout = LOCAL_STDOUT_TAG.exec(rawText)?.[1];

  return stdout ? SET_EFFORT_PATTERN.exec(Bun.stripANSI(stdout).trim())?.[1] : undefined;
};

const parseClaudeModelSwitch = (rawText: string): string | undefined => {
  const stdoutMatch = LOCAL_STDOUT_TAG.exec(rawText);

  if (stdoutMatch?.[1]) {
    const plain = Bun.stripANSI(stdoutMatch[1]).trim();
    const setMatch = SET_MODEL_PATTERN.exec(plain);

    if (setMatch?.[1]) {
      const target = setMatch[1].trim().replace(/\.$/, '');
      const paren = /\(([^()]+)\)\s*$/.exec(target);

      return (paren?.[1] ?? target).trim() || undefined;
    }
  }

  if (COMMAND_NAME_TAG.exec(rawText)?.[1]?.trim().toLowerCase() === '/model') {
    const arg = COMMAND_ARGS_TAG.exec(rawText)?.[1]?.trim();

    if (arg) return arg;
  }

  return undefined;
};

const extractClaudeErrorText = (entry: Raw, msg: Raw): string => {
  const fromBlocks = extractTextBlocks(msg.content);

  if (fromBlocks) return fromBlocks;

  const content = text(entry.content).trim();

  if (content) return content;

  const errRecord = record(entry.error);
  const nested = text(errRecord.message).trim() || text(record(errRecord.error).message).trim();

  if (nested) return nested;

  return typeof entry.error === 'string' ? entry.error.trim() : '';
};

// Claude Code keeps what it adds for the model, like a pasted image's file path, a skill's
// instructions or a compaction's summary, as user entries its own screen never shows.
const hiddenFromOwner = (entry: Raw) => entry.isMeta === true || entry.isCompactSummary === true;

const candidateMeta = async (filePath: string) => {
  const head = await readHeadLines(filePath);
  let cwd: string | undefined;
  let title: string | undefined;

  for (const entry of head) {
    if (!cwd && typeof entry.cwd === 'string' && entry.cwd) cwd = normalizeCwd(entry.cwd);

    if (!title && entry.type === 'summary' && typeof entry.summary === 'string') {
      title = trimTitle(entry.summary);
    }

    if (!title && entry.type === 'user' && entry.isSidechain !== true && !hiddenFromOwner(entry)) {
      title = trimTitle(cleanUserText(extractTextBlocks(record(entry.message).content)));
    }
  }

  return { cwd, title };
};

const claudeMeta = metaByModification(candidateMeta);

const discoverClaude = (cwd: string | undefined, home: string) =>
  discoverProjectJsonls({
    root: claudeRoot(home),
    cwd,
    encodeFolder: encodePathSegment,
    readMeta: claudeMeta,
  });

const recordClaudeToolResults = (content: unknown[], id: string, state: TranscriptParseState) => {
  content.forEach((block, index) => {
    if (!isRecord(block) || block.type !== 'tool_result') return;

    const callId = text(block.tool_use_id);
    const open = callId ? state.openTools.get(callId) : undefined;

    if (callId) state.openTools.delete(callId);

    const output = extractTextBlocks(block.content);

    state.messages.push(
      toolResultMessage(
        `${id}:res:${index}`,
        callId || `${id}:${index}`,
        open?.name ?? 'tool',
        output,
        block.is_error === true,
      ),
    );
  });
};

const handleClaudeUser = (entry: Raw, id: string, state: TranscriptParseState) => {
  const content = record(entry.message).content;

  const rawText =
    typeof content === 'string'
      ? content
      : Array.isArray(content)
        ? extractTextBlocks(content)
        : '';

  const switchedModel = parseClaudeModelSwitch(rawText);

  if (switchedModel) recordClaudeModel(switchedModel, entry.timestamp, state);

  recordThinkingLevel(state, parseClaudeEffort(rawText));

  // Claude Code tells the model a background task ended in a user entry of its own, as XML whose
  // summary reads like `Agent "Fix the build" finished`.
  if (record(entry.origin).kind === 'task-notification') {
    const summary = TASK_SUMMARY_TAG.exec(rawText)?.[1]?.trim();

    if (summary) state.messages.push({ id: `${id}:task`, role: 'system', text: summary });

    return;
  }

  if (hiddenFromOwner(entry)) return;

  if (typeof content === 'string') {
    const value = cleanUserText(content);

    if (value) {
      state.thinking = undefined;
      state.messages.push({ id, role: 'user', text: value });
    }

    return;
  }

  if (!Array.isArray(content)) return;

  const userText = cleanUserText(rawText);
  const images = extractImageBlocks(content);

  if (userText || images.length > 0) {
    state.thinking = undefined;
    state.messages.push({
      id: `${id}:text`,
      role: 'user',
      text: userText,
      ...(images.length > 0 ? { images } : {}),
    });
  }

  recordClaudeToolResults(content, id, state);
};

const handleClaudeAssistant = (entry: Raw, id: string, state: TranscriptParseState) => {
  const msg = record(entry.message);

  const isError =
    entry.isApiErrorMessage === true ||
    (typeof entry.error === 'string' && entry.error.trim().length > 0);

  if (isError) {
    state.thinking = undefined;
    recordClaudeModel(text(msg.model), entry.timestamp, state);

    const message = extractClaudeErrorText(entry, msg) || 'API request failed.';

    state.messages.push({ id: `${id}:error`, role: 'system', text: message, error: true });

    return;
  }

  const usage = record(msg.usage);

  const tokens =
    positiveNumber(usage.input_tokens) +
    positiveNumber(usage.cache_read_input_tokens) +
    positiveNumber(usage.cache_creation_input_tokens);

  if (tokens > 0) state.contextTokens = tokens;

  parseAssistantBlocks(msg, id, state, 'tool_use', 'input');
  recordClaudeModel(text(msg.model), entry.timestamp, state);
};

const handleClaudeSystem = (entry: Raw, id: string, state: TranscriptParseState) => {
  if (entry.subtype === 'compact_boundary') {
    state.messages.push({ id: `${id}:compacted`, role: 'system', text: 'Conversation compacted' });

    return;
  }

  if (entry.subtype !== 'api_error' && entry.level !== 'error') return;

  const message = extractClaudeErrorText(entry, {});

  if (!message) return;

  state.thinking = undefined;
  state.messages.push({ id: `${id}:error`, role: 'system', text: message, error: true });
};

export const parseClaudeTranscript = (
  raw: string,
  limit: number,
  agentId?: string,
): ParsedTranscript => {
  const state = createParseState();
  const entries = parseJsonLines(raw);

  entries.forEach((entry, index) => {
    // A session's own transcript can hold its subagents' entries too, as sidechains.
    if (agentId === undefined ? entry.isSidechain === true : entry.agentId !== agentId) return;

    const id = text(entry.uuid) || `claude-${index}`;

    if (entry.type === 'user') handleClaudeUser(entry, id, state);
    else if (entry.type === 'assistant') handleClaudeAssistant(entry, id, state);
    else if (entry.type === 'system') handleClaudeSystem(entry, id, state);
  });

  return finishParsedTranscript(state, limit);
};

const enrichClaude = async (
  parsed: ParsedTranscript,
  context: TranscriptEnrichContext,
): Promise<ParsedTranscript> =>
  // `/effort` saves its level as `effortLevel`, which every session then starts at.
  applyLiveSettings(
    parsed,
    await readLiveSettings(claudeSettingsPath(context.home), jsonSettings('effortLevel')),
  );

const readAgentMeta = metaByModification(async (metaPath: string) => {
  const meta = record(JSON.parse(await readFile(metaPath, 'utf8')));

  return {
    type: text(meta.agentType).trim(),
    description: trimTitle(text(meta.description)),
    finished: meta.finished === true,
  };
});

const INTERRUPTED = '[Request interrupted by user';

// Claude Code marks a subagent finished when it ends on its own, but not one the owner stops, whose
// transcript ends on the interruption instead.
const endedByInterruption = metaByModification(async (filePath: string) => {
  const last = parseJsonLines((await readBoundedTail(filePath, 4096)).text).at(-1);
  const content = record(last?.message).content;

  return (typeof content === 'string' ? content : extractTextBlocks(content)).startsWith(
    INTERRUPTED,
  );
});

// Claude Code keeps each subagent as `agent-<id>.jsonl`, with what it was asked in `agent-<id>.meta.json`,
// in a folder named for the session beside the session's own transcript.
const subagentFolder = (session: TranscriptCandidate) =>
  join(dirname(session.filePath), session.id, 'subagents');

const readSubagent = async (
  root: string,
  folder: string,
  metaName: string,
): Promise<TranscriptSubagent | undefined> => {
  const id = sanitizeSessionId(metaName.slice('agent-'.length, -'.meta.json'.length));

  if (!id) return undefined;

  const [transcript, metaFile] = await Promise.all([
    assertSafeTranscriptFile(root, join(folder, `agent-${id}.jsonl`)),
    assertSafeTranscriptFile(root, join(folder, metaName)),
  ]);

  const meta = await readAgentMeta(metaFile.path, metaFile.mtimeMs);

  const done = meta.finished || (await endedByInterruption(transcript.path, transcript.mtimeMs));

  return {
    id,
    filePath: transcript.path,
    name: meta.type || 'Subagent',
    ...(meta.description ? { description: meta.description } : {}),
    state: done ? 'done' : 'running',
    ...(transcript.birthtimeMs > 0 ? { createdAt: transcript.birthtimeMs } : {}),
    updatedAt: transcript.mtimeMs,
  };
};

// Claude Code names the session each running process is in at `sessions/<pid>.json` from launch,
// before that session writes its transcript.
const claudeProcessSession = async (pid: number, home: string) => {
  try {
    const entry = record(
      JSON.parse(await readFile(join(claudeDir(home), 'sessions', `${pid}.json`), 'utf8')),
    );

    return entry.pid === pid ? sanitizeSessionId(text(entry.sessionId)) : undefined;
  } catch {
    return undefined;
  }
};

const listClaudeSubagents = async (
  session: TranscriptCandidate,
  home: string,
): Promise<SubagentListing> => {
  const folder = subagentFolder(session);
  const names = await readdir(folder).catch((): string[] => []);

  const agents = await Promise.all(
    names
      .filter((name) => name.startsWith('agent-') && name.endsWith('.meta.json'))
      .map((name) => readSubagent(claudeRoot(home), folder, name).catch(() => undefined)),
  );

  return {
    agents: agents.filter((agent): agent is TranscriptSubagent => agent !== undefined),
    watchPaths: [folder],
  };
};

export const claudeAdapter: TranscriptAdapter = {
  harness: 'claude',
  rootDir: claudeRoot,
  discover: discoverClaude,
  parse: parseClaudeTranscript,
  extraWatchPaths: (_sessionId, home) => [claudeSettingsPath(home)],
  enrich: enrichClaude,
  screenQuestion: claudeScreenQuestion,
  subagents: listClaudeSubagents,
  processSession: claudeProcessSession,
};

import { join } from 'node:path';

import { isRecord, type Raw, record, text } from '@visor/shared/json-shape';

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
  toolResultMessage,
  trimTitle,
} from '../normalize';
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
  type TranscriptParseState,
} from './shared';
import type { ParsedTranscript, TranscriptAdapter, TranscriptEnrichContext } from './types';

const claudeDir = (home: string) => join(home, '.claude');
const claudeRoot = (home: string) => join(claudeDir(home), 'projects');
const claudeSettingsPath = (home: string) => join(claudeDir(home), 'settings.json');

const SET_MODEL_PATTERN = /Set model to\s+([^\n]+)/i;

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

const candidateMeta = async (filePath: string) => {
  const head = await readHeadLines(filePath);
  let cwd: string | undefined;
  let title: string | undefined;

  for (const entry of head) {
    if (!cwd && typeof entry.cwd === 'string' && entry.cwd) cwd = normalizeCwd(entry.cwd);

    if (!title && entry.type === 'summary' && typeof entry.summary === 'string')
      title = trimTitle(entry.summary);

    if (!title && entry.type === 'user' && entry.isSidechain !== true)
      title = trimTitle(cleanUserText(extractTextBlocks(record(entry.message).content)));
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
  if (entry.subtype !== 'api_error' && entry.level !== 'error') return;

  const message = extractClaudeErrorText(entry, {});

  if (!message) return;

  state.thinking = undefined;
  state.messages.push({ id: `${id}:error`, role: 'system', text: message, error: true });
};

export const parseClaudeTranscript = (raw: string, limit: number): ParsedTranscript => {
  const state = createParseState();
  const entries = parseJsonLines(raw);

  entries.forEach((entry, index) => {
    if (entry.isSidechain === true) return;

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

export const claudeAdapter: TranscriptAdapter = {
  harness: 'claude',
  rootDir: claudeRoot,
  discover: discoverClaude,
  parse: parseClaudeTranscript,
  extraWatchPaths: (_sessionId, home) => [claudeSettingsPath(home)],
  enrich: enrichClaude,
  screenQuestion: claudeScreenQuestion,
};

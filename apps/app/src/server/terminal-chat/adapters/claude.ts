import { join } from 'node:path';

import { isRecord, type Raw, record, text } from '@visor/shared/json-shape';

import {
  cleanUserText,
  encodePathSegment,
  extractImageBlocks,
  extractTextBlocks,
  normalizeCwd,
  parseJsonLines,
  readHeadLines,
  toolResultMessage,
  trimTitle,
} from '../normalize';
import {
  createParseState,
  discoverProjectJsonls,
  finishParsedTranscript,
  parseAssistantBlocks,
  positiveNumber,
  type TranscriptParseState,
} from './shared';
import type { ParsedTranscript, TranscriptAdapter } from './types';

const claudeRoot = (home: string) => join(home, '.claude', 'projects');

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

const discoverClaude = (cwd: string | undefined, home: string) =>
  discoverProjectJsonls({
    root: claudeRoot(home),
    cwd,
    encodeFolder: encodePathSegment,
    readMeta: candidateMeta,
  });

const handleClaudeUser = (entry: Raw, id: string, state: TranscriptParseState) => {
  const content = record(entry.message).content;

  if (typeof content === 'string') {
    const value = cleanUserText(content);

    if (value) {
      state.thinking = undefined;
      state.messages.push({ id, role: 'user', text: value });
    }

    return;
  }

  if (!Array.isArray(content)) return;

  const userText = cleanUserText(extractTextBlocks(content));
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

export const parseClaudeTranscript = (raw: string, limit: number): ParsedTranscript => {
  const state = createParseState();
  const entries = parseJsonLines(raw);

  entries.forEach((entry, index) => {
    if (entry.isSidechain === true) return;

    const id = text(entry.uuid) || `claude-${index}`;

    if (entry.type === 'user') handleClaudeUser(entry, id, state);
    else if (entry.type === 'assistant') {
      const msg = record(entry.message);
      const usage = record(msg.usage);

      const tokens =
        positiveNumber(usage.input_tokens) +
        positiveNumber(usage.cache_read_input_tokens) +
        positiveNumber(usage.cache_creation_input_tokens);

      if (tokens > 0) state.contextTokens = tokens;

      parseAssistantBlocks(msg, id, state, 'tool_use', 'input');
    }
  });

  return finishParsedTranscript(state, limit);
};

export const claudeAdapter: TranscriptAdapter = {
  harness: 'claude',
  rootDir: claudeRoot,
  discover: discoverClaude,
  parse: parseClaudeTranscript,
};

import { join } from 'node:path';

import { isRecord, type Raw, record, text } from '@visor/shared/json-shape';

import {
  cleanUserText,
  encodePathSegment,
  extractImageBlocks,
  extractTextBlocks,
  normalizeCwd,
  normalizeToolName,
  parseJsonLines,
  readHeadLines,
  sanitizeSessionId,
  toolResultMessage,
  trimTitle,
} from '../normalize';
import {
  applyLiveModelOverride,
  createParseState,
  discoverProjectJsonls,
  finishParsedTranscript,
  jsonField,
  metaByModification,
  parseAssistantBlocks,
  positiveNumber,
  qualifyProviderModel,
  readLiveModelFile,
  recordThinkingLevel,
  seedThinkingLevel,
  type TranscriptParseState,
} from './shared';
import type { ParsedTranscript, TranscriptAdapter, TranscriptEnrichContext } from './types';

const piDir = (home: string) => join(home, '.pi', 'agent');
const piRoot = (home: string) => join(piDir(home), 'sessions');
const piSettingsPath = (home: string) => join(piDir(home), 'settings.json');

const encodePiFolder = (cwd: string) => `--${encodePathSegment(cwd).replace(/^-/, '')}--`;

// Pi writes its full system prompt (~50-80 KB) before the first user turn and `session_info` title.
const PI_HEAD_BYTES = 262_144;

const piCandidateMeta = async (filePath: string) => {
  const head = await readHeadLines(filePath, PI_HEAD_BYTES);
  let id: string | undefined;
  let cwd: string | undefined;
  let sessionName: string | undefined;
  let firstUser: string | undefined;

  for (const entry of head) {
    if (entry.type === 'session') {
      if (typeof entry.id === 'string') id = sanitizeSessionId(entry.id);

      if (typeof entry.cwd === 'string' && entry.cwd) cwd = normalizeCwd(entry.cwd);
    }

    if (entry.type === 'session_info' && typeof entry.name === 'string') {
      const cleaned = trimTitle(entry.name);

      if (cleaned) sessionName = cleaned;
    }

    if (!firstUser && entry.type === 'message') {
      const msg = record(entry.message);

      if (msg.role === 'user') firstUser = trimTitle(cleanUserText(extractTextBlocks(msg.content)));
    }
  }

  return { id, cwd, title: sessionName ?? firstUser };
};

const piMeta = metaByModification(piCandidateMeta);

const discoverPi = (cwd: string | undefined, home: string) =>
  discoverProjectJsonls({
    root: piRoot(home),
    cwd,
    encodeFolder: encodePiFolder,
    readMeta: piMeta,
  });

// Pi transcripts are trees linked by `parentId`; walk from the latest entry back to its root.
const activeBranch = (entries: Raw[]): Raw[] => {
  const byId = new Map<string, Raw>();
  let leaf: Raw | undefined;

  for (const entry of entries) {
    if (entry.type === 'session') continue;

    const id = text(entry.id);

    if (!id) continue;

    byId.set(id, entry);
    leaf = entry;
  }

  if (!leaf) return entries;

  const branch: Raw[] = [];
  const seen = new Set<string>();
  let cursor: Raw | undefined = leaf;

  while (cursor) {
    const id = text(cursor.id);

    if (seen.has(id)) break;

    seen.add(id);
    branch.push(cursor);

    const parentId = text(cursor.parentId);

    cursor = parentId ? byId.get(parentId) : undefined;
  }

  return branch.reverse();
};

const handlePiMessage = (msg: Raw, id: string, state: TranscriptParseState) => {
  const role = text(msg.role);

  if (role === 'user') {
    const userText = cleanUserText(extractTextBlocks(msg.content));
    const images = extractImageBlocks(msg.content);

    if (userText || images.length > 0) {
      state.thinking = undefined;
      state.messages.push({
        id,
        role: 'user',
        text: userText,
        ...(images.length > 0 ? { images } : {}),
      });
    }

    return;
  }

  if (role === 'assistant') {
    const usage = record(msg.usage);

    const tokens =
      positiveNumber(usage.input) +
        positiveNumber(usage.cacheRead) +
        positiveNumber(usage.cacheWrite) || positiveNumber(usage.totalTokens);

    if (tokens > 0) state.contextTokens = tokens;

    parseAssistantBlocks(msg, id, state, 'toolCall', 'arguments');
    recordThinkingLevel(state, msg.thinkingLevel);

    // Keep `provider/model` intact so provider usage and switcher matching work after assistant turns.
    const qualified = qualifyProviderModel(text(msg.provider), text(msg.model));

    if (qualified) state.model = qualified;

    const stopReason = text(msg.stopReason);

    if (stopReason === 'error' || stopReason === 'aborted') {
      state.thinking = undefined;

      const detail = text(msg.errorMessage).trim();

      state.messages.push({
        id: `${id}:${stopReason}`,
        role: 'system',
        text: detail || (stopReason === 'error' ? 'Model request failed.' : 'Operation aborted.'),
        ...(stopReason === 'error' ? { error: true } : {}),
      });
    }

    return;
  }

  if (role === 'toolResult') {
    const callId = text(msg.toolCallId) || `${id}:res`;
    const open = state.openTools.get(callId);

    state.openTools.delete(callId);

    const name = normalizeToolName(text(msg.toolName) || open?.name || 'tool');
    const output = extractTextBlocks(msg.content);

    state.messages.push(toolResultMessage(id, callId, name, output, msg.isError === true));
  }
};

export const parsePiTranscript = (raw: string, limit: number): ParsedTranscript => {
  const state = createParseState();
  const branch = activeBranch(parseJsonLines(raw));

  branch.forEach((entry, index) => {
    const id = text(entry.id) || `pi-${index}`;

    if (entry.type === 'thinking_level_change') {
      recordThinkingLevel(state, entry.thinkingLevel);

      return;
    }

    if (entry.type === 'model_change') {
      const qualified = qualifyProviderModel(text(entry.provider), text(entry.modelId));

      if (qualified) state.model = qualified;

      return;
    }

    if (entry.type === 'message') handlePiMessage(record(entry.message), id, state);
  });

  return finishParsedTranscript(state, limit, 'prompt');
};

const extractPiDefaultModel = (raw: string): string | undefined => {
  const parsed: unknown = JSON.parse(raw);

  if (!isRecord(parsed)) return undefined;

  return qualifyProviderModel(text(parsed.defaultProvider), text(parsed.defaultModel)) || undefined;
};

const enrichPi = async (
  parsed: ParsedTranscript,
  context: TranscriptEnrichContext,
): Promise<ParsedTranscript> => {
  const settings = piSettingsPath(context.home);

  // Pi `/model` writes `model_change` directly to the JSONL without persisting to settings.json,
  // so settings.json only seeds sessions that have not recorded a model yet.
  const modelled = parsed.model
    ? parsed
    : applyLiveModelOverride(parsed, await readLiveModelFile(settings, extractPiDefaultModel));

  return seedThinkingLevel(modelled, settings, jsonField('defaultThinkingLevel'));
};

export const piAdapter: TranscriptAdapter = {
  harness: 'pi',
  rootDir: piRoot,
  discover: discoverPi,
  parse: parsePiTranscript,
  extraWatchPaths: (_sessionId, home) => [piSettingsPath(home)],
  enrich: enrichPi,
};

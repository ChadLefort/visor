import { join } from 'node:path';

import { LooseFlagSchema, LooseTextSchema } from '@visor/shared/wire';
import * as z from 'zod/mini';

import {
  cleanUserText,
  encodePathSegment,
  extractImageBlocks,
  extractTextBlocks,
  looseRecord,
  normalizeCwd,
  normalizeToolName,
  parseJsonLines,
  readHeadLines,
  sanitizeSessionId,
  toolResultMessage,
  trimTitle,
} from '../normalize';
import {
  applyLiveSettings,
  createParseState,
  discoverProjectJsonls,
  finishParsedTranscript,
  metaByModification,
  parseAssistantBlocks,
  qualifyProviderModel,
  readLiveSettings,
  recordThinkingLevel,
  TokenCountSchema,
} from './shared';
import type { TranscriptParseState } from './shared';
import type { ParsedTranscript, TranscriptAdapter, TranscriptEnrichContext } from './types';

const piDir = (home: string) => join(home, '.pi', 'agent');
const piRoot = (home: string) => join(piDir(home), 'sessions');
const piSettingsPath = (home: string) => join(piDir(home), 'settings.json');

const PiMessageSchema = looseRecord({
  role: LooseTextSchema,
  content: z.optional(z.unknown()),
  usage: looseRecord({
    input: TokenCountSchema,
    cacheRead: TokenCountSchema,
    cacheWrite: TokenCountSchema,
    totalTokens: TokenCountSchema,
  }),
  thinkingLevel: z.optional(z.unknown()),
  provider: LooseTextSchema,
  model: LooseTextSchema,
  stopReason: LooseTextSchema,
  errorMessage: LooseTextSchema,
  toolCallId: LooseTextSchema,
  toolName: LooseTextSchema,
  isError: LooseFlagSchema,
});

type PiMessage = z.output<typeof PiMessageSchema>;

const PiEntrySchema = z.object({
  type: LooseTextSchema,
  id: LooseTextSchema,
  parentId: LooseTextSchema,
  cwd: LooseTextSchema,
  name: LooseTextSchema,
  thinkingLevel: z.optional(z.unknown()),
  provider: LooseTextSchema,
  modelId: LooseTextSchema,
  message: PiMessageSchema,
});

type PiEntry = z.output<typeof PiEntrySchema>;

const PiSettingsSchema = looseRecord({
  defaultProvider: LooseTextSchema,
  defaultModel: LooseTextSchema,
  defaultThinkingLevel: z.optional(z.unknown()),
});

const encodePiFolder = (cwd: string) => `--${encodePathSegment(cwd).replace(/^-/, '')}--`;

// Pi writes its full system prompt (~50-80 KB) before the first user turn and `session_info` title.
const PI_HEAD_BYTES = 262_144;

const piCandidateMeta = async (filePath: string) => {
  const head = await readHeadLines(filePath, PiEntrySchema, PI_HEAD_BYTES);
  let id: string | undefined;
  let cwd: string | undefined;
  let sessionName: string | undefined;
  let firstUser: string | undefined;

  for (const entry of head) {
    if (entry.type === 'session') {
      if (entry.id) id = sanitizeSessionId(entry.id);

      if (entry.cwd) cwd = normalizeCwd(entry.cwd);
    }

    if (entry.type === 'session_info') {
      const cleaned = trimTitle(entry.name);

      if (cleaned) sessionName = cleaned;
    }

    if (!firstUser && entry.type === 'message') {
      const msg = entry.message;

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

const activeBranch = (entries: PiEntry[]): PiEntry[] => {
  const byId = new Map<string, PiEntry>();
  let leaf: PiEntry | undefined;

  for (const entry of entries) {
    if (entry.type === 'session') continue;

    const { id } = entry;

    if (!id) continue;

    byId.set(id, entry);
    leaf = entry;
  }

  if (!leaf) return entries;

  const branch: PiEntry[] = [];
  const seen = new Set<string>();
  let cursor: PiEntry | undefined = leaf;

  while (cursor) {
    const { id } = cursor;

    if (seen.has(id)) break;

    seen.add(id);
    branch.push(cursor);

    cursor = cursor.parentId ? byId.get(cursor.parentId) : undefined;
  }

  return branch.reverse();
};

const handlePiAssistant = (msg: PiMessage, id: string, state: TranscriptParseState) => {
  const { usage } = msg;
  const tokens = usage.input + usage.cacheRead + usage.cacheWrite || usage.totalTokens;

  if (tokens > 0) state.contextTokens = tokens;

  parseAssistantBlocks(msg.content, id, state, 'toolCall', 'arguments');
  recordThinkingLevel(state, msg.thinkingLevel);

  // Keep `provider/model` intact so provider usage and switcher matching work after assistant turns.
  const qualified = qualifyProviderModel(msg.provider, msg.model);

  if (qualified) state.model = qualified;

  const { stopReason } = msg;

  if (stopReason === 'error' || stopReason === 'aborted') {
    state.thinking = undefined;

    const detail = msg.errorMessage.trim();

    state.messages.push({
      id: `${id}:${stopReason}`,
      role: 'system',
      text: detail || (stopReason === 'error' ? 'Model request failed.' : 'Operation aborted.'),
      ...(stopReason === 'error' ? { error: true } : {}),
    });
  }
};

const handlePiMessage = (msg: PiMessage, id: string, state: TranscriptParseState) => {
  const { role } = msg;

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
    handlePiAssistant(msg, id, state);

    return;
  }

  if (role === 'toolResult') {
    const callId = msg.toolCallId || `${id}:res`;
    const open = state.openTools.get(callId);

    state.openTools.delete(callId);

    const name = normalizeToolName(msg.toolName || open?.name || 'tool');
    const output = extractTextBlocks(msg.content);

    state.messages.push(toolResultMessage(id, callId, name, output, msg.isError));
  }
};

export const parsePiTranscript = (raw: string, limit: number): ParsedTranscript => {
  const state = createParseState();
  const branch = activeBranch(parseJsonLines(raw, PiEntrySchema));

  branch.forEach((entry, index) => {
    const id = entry.id || `pi-${index}`;

    if (entry.type === 'thinking_level_change') {
      recordThinkingLevel(state, entry.thinkingLevel);

      return;
    }

    if (entry.type === 'model_change') {
      const qualified = qualifyProviderModel(entry.provider, entry.modelId);

      if (qualified) state.model = qualified;

      return;
    }

    if (entry.type === 'message') handlePiMessage(entry.message, id, state);
  });

  return finishParsedTranscript(state, limit, 'prompt');
};

const piSettings = (raw: string) => {
  const parsed = PiSettingsSchema.parse(JSON.parse(raw));

  return {
    model: qualifyProviderModel(parsed.defaultProvider, parsed.defaultModel),
    thinkingLevel: parsed.defaultThinkingLevel,
  };
};

const enrichPi = async (
  parsed: ParsedTranscript,
  context: TranscriptEnrichContext,
): Promise<ParsedTranscript> => {
  // Pi `/model` writes `model_change` to the JSONL without saving it to settings.json, and this
  // reads no time for it, so settings.json only stands in for a session that has recorded no model.
  return applyLiveSettings(
    parsed,
    await readLiveSettings(piSettingsPath(context.home), piSettings),
  );
};

export const piAdapter: TranscriptAdapter = {
  harness: 'pi',
  rootDir: piRoot,
  discover: discoverPi,
  parse: parsePiTranscript,
  extraWatchPaths: (_sessionId, home) => [piSettingsPath(home)],
  enrich: enrichPi,
};

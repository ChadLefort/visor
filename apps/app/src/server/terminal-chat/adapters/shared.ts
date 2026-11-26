import { readdir } from 'node:fs/promises';
import { basename, join } from 'node:path';

import { isRecord, type Raw, text } from '@visor/shared/json-shape';
import type { Message } from '@visor/shared/types';

import {
  finalizeTranscript,
  normalizeCwd,
  normalizeToolName,
  type OpenTool,
  openToolsToLive,
  sanitizeSessionId,
  toolCallMessage,
} from '../normalize';
import { assertSafeTranscriptFile } from '../safe-fs';
import type { ParsedTranscript, TranscriptCandidate } from './types';

const MAX_PROJECT_DIRS = 40;
const MAX_CANDIDATES = 30;

export type TranscriptParseState = {
  messages: Message[];
  openTools: Map<string, OpenTool>;
  thinking?: string;
  model?: string;
};

export const createParseState = (): TranscriptParseState => ({
  messages: [],
  openTools: new Map(),
});

export const finishParsedTranscript = (
  state: TranscriptParseState,
  limit: number,
): ParsedTranscript => {
  const finalized = finalizeTranscript(state.messages, openToolsToLive(state.openTools), limit);

  return {
    ...finalized,
    ...(state.model ? { model: state.model } : {}),
    ...(state.thinking ? { thinking: state.thinking } : {}),
  };
};

export const parseAssistantBlocks = (
  msg: Raw,
  id: string,
  state: TranscriptParseState,
  toolBlockType: 'tool_use' | 'toolCall',
  argsField: 'input' | 'arguments',
) => {
  const model = text(msg.model);

  if (model) state.model = model;

  if (!Array.isArray(msg.content)) return;

  msg.content.forEach((block, index) => {
    if (!isRecord(block)) return;

    const kind = text(block.type);

    if (kind === 'thinking') {
      const thought = text(block.thinking).trim();

      if (thought) state.thinking = thought;

      return;
    }

    if (kind === 'text') {
      const reply = text(block.text).trim();

      if (reply) state.messages.push({ id: `${id}:text:${index}`, role: 'assistant', text: reply });

      return;
    }

    if (kind === toolBlockType) {
      const callId = text(block.id) || `${id}:call:${index}`;
      const name = normalizeToolName(text(block.name) || 'tool');
      const args = block[argsField];

      state.openTools.set(callId, { name, args });
      state.messages.push(toolCallMessage(`${id}:call:${index}`, callId, name, args));
    }
  });
};

type CandidateMeta = {
  id?: string;
  cwd?: string;
  title?: string;
};

const readDirSafe = (dir: string) => readdir(dir, { withFileTypes: true }).catch(() => []);

const scanProjectFolder = async (
  root: string,
  folder: string,
  expectedCwd: string | undefined,
  trustFolderMatch: boolean,
  readMeta: (filePath: string) => Promise<CandidateMeta>,
): Promise<TranscriptCandidate[]> => {
  const entries = await readDirSafe(folder);
  const found: TranscriptCandidate[] = [];

  for (const entry of entries) {
    if (!entry.isFile() || !entry.name.endsWith('.jsonl')) continue;

    const safe = await assertSafeTranscriptFile(root, join(folder, entry.name)).catch(
      () => undefined,
    );

    if (!safe) continue;

    const meta = await readMeta(safe.path).catch((): CandidateMeta => ({}));
    const id = meta.id ?? sanitizeSessionId(basename(entry.name, '.jsonl'));

    if (!id) continue;

    if (expectedCwd && !trustFolderMatch && meta.cwd !== expectedCwd) continue;

    if (expectedCwd && meta.cwd && meta.cwd !== expectedCwd) continue;

    found.push({
      id,
      filePath: safe.path,
      cwd: meta.cwd,
      title: meta.title,
      updatedAt: safe.mtimeMs,
    });
  }

  return found;
};

type ProjectDiscoveryOptions = {
  root: string;
  cwd: string | undefined;
  encodeFolder: (normalizedCwd: string) => string;
  readMeta: (filePath: string) => Promise<CandidateMeta>;
};

export const discoverProjectJsonls = async ({
  root,
  cwd,
  encodeFolder,
  readMeta,
}: ProjectDiscoveryOptions): Promise<TranscriptCandidate[]> => {
  const expectedCwd = cwd ? normalizeCwd(cwd) : undefined;

  if (expectedCwd) {
    const direct = await scanProjectFolder(
      root,
      join(root, encodeFolder(expectedCwd)),
      expectedCwd,
      true,
      readMeta,
    );

    if (direct.length > 0)
      return direct.toSorted((a, b) => b.updatedAt - a.updatedAt).slice(0, MAX_CANDIDATES);
  }

  const dirs = (await readDirSafe(root))
    .filter((entry) => entry.isDirectory())
    .slice(0, MAX_PROJECT_DIRS);

  const results = await Promise.all(
    dirs.map((dir) => scanProjectFolder(root, join(root, dir.name), expectedCwd, false, readMeta)),
  );

  return results
    .flat()
    .toSorted((a, b) => b.updatedAt - a.updatedAt)
    .slice(0, MAX_CANDIDATES);
};

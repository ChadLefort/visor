import { readdir } from 'node:fs/promises';
import { basename, join } from 'node:path';

import { isRecord, type Raw, text } from '@visor/shared/json-shape';
import type {
  TerminalChatQuestion,
  TerminalChatQuestionSubmitMode,
} from '@visor/shared/terminal-chat';
import { TOOL_NAMES } from '@visor/shared/tool-catalog';
import type { Message } from '@visor/shared/types';

import type { PendingLocalImage } from '../images';
import {
  finalizeTranscript,
  normalizeCwd,
  normalizeToolName,
  type OpenTool,
  openToolsToLive,
  parseQuestionInput,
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
  pendingImages: PendingLocalImage[];
  thinking?: string;
  model?: string;
  contextTokens?: number;
  contextWindow?: number;
};

export const positiveNumber = (value: unknown): number =>
  typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : 0;

export const createParseState = (): TranscriptParseState => ({
  messages: [],
  openTools: new Map(),
  pendingImages: [],
});

const findOpenMenuQuestion = (
  openTools: ReadonlyMap<string, OpenTool>,
): TerminalChatQuestion | undefined => {
  for (const [callId, tool] of [...openTools.entries()].reverse()) {
    if (tool.name !== TOOL_NAMES.ask_question) continue;

    const parsed = parseQuestionInput(callId, tool.args, 'tui-menu');

    if (parsed) return parsed;
  }

  return undefined;
};

const findOpenPromptQuestion = (messages: readonly Message[]): TerminalChatQuestion | undefined => {
  const failedIds = new Set(
    messages
      .filter((msg) => msg.toolPhase === 'result' && msg.error === true && msg.toolCallId)
      .map((msg) => msg.toolCallId!),
  );

  for (let index = messages.length - 1; index >= 0; index -= 1) {
    const msg = messages[index]!;

    if (msg.role === 'user') return undefined;

    if (msg.toolName !== TOOL_NAMES.ask_question || msg.toolPhase !== 'call') continue;

    if (msg.toolCallId && failedIds.has(msg.toolCallId)) continue;

    const parsed = parseQuestionInput(msg.toolCallId ?? msg.id, msg.toolArguments, 'prompt');

    if (parsed) return parsed;
  }

  return undefined;
};

export const finishParsedTranscript = (
  state: TranscriptParseState,
  limit: number,
  submitMode: TerminalChatQuestionSubmitMode = 'tui-menu',
): ParsedTranscript => {
  // Interactive TUI question tools (like Pi's `ask_user_question` extension or Claude's
  // `AskUserQuestion`) stay open in `openTools` until answered; non-blocking prompt tools return
  // immediately and wait for a normal user reply.
  const question =
    findOpenMenuQuestion(state.openTools) ??
    (submitMode === 'prompt' ? findOpenPromptQuestion(state.messages) : undefined);

  const finalized = finalizeTranscript(
    state.messages,
    openToolsToLive(state.openTools, question?.id),
    limit,
  );

  const visibleIds = new Set(finalized.messages.map((msg) => msg.id));
  const pendingImages = state.pendingImages.filter((ref) => visibleIds.has(ref.messageId));

  return {
    ...finalized,
    ...(state.model ? { model: state.model } : {}),
    ...(state.contextTokens !== undefined ? { contextTokens: state.contextTokens } : {}),
    ...(state.contextWindow !== undefined ? { contextWindow: state.contextWindow } : {}),
    ...(state.thinking ? { thinking: state.thinking } : {}),
    ...(question ? { question } : {}),
    ...(pendingImages.length > 0 ? { pendingImages } : {}),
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
      const rawArgs = block[argsField];

      const args =
        isRecord(rawArgs) && typeof rawArgs.pattern === 'string' && rawArgs.query === undefined
          ? { ...rawArgs, query: rawArgs.pattern }
          : rawArgs;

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
      ...(safe.birthtimeMs > 0 ? { createdAt: safe.birthtimeMs } : {}),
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

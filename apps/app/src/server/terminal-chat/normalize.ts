import { open } from 'node:fs/promises';

import { isRecord, type Raw, text as rawText } from '@visor/shared/json-shape';
import { TerminalChatSessionIdSchema } from '@visor/shared/terminal-chat';
import { TOOL_NAMES } from '@visor/shared/tool-catalog';
import type { LiveTool, Message } from '@visor/shared/types';

export const DEFAULT_MESSAGE_LIMIT = 60;
const MAX_MESSAGE_LIMIT = 200;

const TOOL_NAME_MAP: Record<string, string> = {
  Read: TOOL_NAMES.read,
  read_file: TOOL_NAMES.read,
  Edit: TOOL_NAMES.edit,
  MultiEdit: TOOL_NAMES.edit,
  edit_file: TOOL_NAMES.edit,
  apply_patch: TOOL_NAMES.edit,
  Write: TOOL_NAMES.write,
  write_file: TOOL_NAMES.write,
  Bash: TOOL_NAMES.bash,
  exec_command: TOOL_NAMES.bash,
  shell_command: TOOL_NAMES.bash,
  run_command: TOOL_NAMES.bash,
  Glob: TOOL_NAMES.find_files,
  find_by_name: TOOL_NAMES.find_files,
  Grep: TOOL_NAMES.grep,
  grep_search: TOOL_NAMES.grep,
  WebSearch: TOOL_NAMES.web_search,
  search_web: TOOL_NAMES.web_search,
  WebFetch: TOOL_NAMES.web_fetch,
  web_fetch: TOOL_NAMES.web_fetch,
  Agent: TOOL_NAMES.delegate,
  Task: TOOL_NAMES.delegate,
  invoke_subagent: TOOL_NAMES.delegate,
};

/** Maps external harness tool names onto Visor's tool catalog while preserving MCP and unknown names. */
export const normalizeToolName = (name: string): string =>
  Object.hasOwn(TOOL_NAME_MAP, name) ? TOOL_NAME_MAP[name]! : name;

const stringifyArguments = (args: unknown): string => {
  if (typeof args === 'string') return args;

  try {
    return JSON.stringify(args ?? {});
  } catch {
    return '{}';
  }
};

const encodeToolOutput = (output: string): string =>
  JSON.stringify([{ type: 'text', text: output }]);

export const toolCallMessage = (
  id: string,
  callId: string,
  name: string,
  args: unknown,
): Message => ({
  id,
  role: 'tool',
  text: '',
  toolName: normalizeToolName(name),
  toolCallId: callId,
  toolPhase: 'call',
  toolArguments: stringifyArguments(args),
});

export const toolResultMessage = (
  id: string,
  callId: string,
  name: string,
  output: string,
  error = false,
): Message => ({
  id,
  role: 'tool',
  text: encodeToolOutput(output),
  toolName: normalizeToolName(name),
  toolCallId: callId,
  toolPhase: 'result',
  ...(error ? { error: true } : {}),
});

export type OpenTool = { name: string; args: unknown };

export const openToolsToLive = (openTools: ReadonlyMap<string, OpenTool>): LiveTool[] =>
  [...openTools.entries()].map(([id, tool]) => ({
    id,
    name: tool.name,
    arguments: stringifyArguments(tool.args),
    output: '',
  }));

export const clampMessageLimit = (limit: number | undefined): number => {
  if (limit === undefined || !Number.isFinite(limit)) return DEFAULT_MESSAGE_LIMIT;

  return Math.min(Math.max(Math.trunc(limit), 1), MAX_MESSAGE_LIMIT);
};

export const finalizeTranscript = (
  messages: Message[],
  tools: LiveTool[],
  maxMessages = DEFAULT_MESSAGE_LIMIT,
) => {
  const limit = clampMessageLimit(maxMessages);
  const hasEarlier = messages.length > limit;

  return {
    messages: hasEarlier ? messages.slice(-limit) : messages,
    tools,
    hasEarlier,
  };
};

export const parseJsonLines = (raw: string): Raw[] => {
  const entries: Raw[] = [];

  for (const line of raw.split('\n')) {
    const trimmed = line.trim();

    if (!trimmed) continue;

    try {
      const parsed: unknown = JSON.parse(trimmed);

      if (isRecord(parsed)) entries.push(parsed);
    } catch {
      // Skip incomplete or malformed trailing JSONL lines.
    }
  }

  return entries;
};

/** Reads the first `maxBytes` of a JSONL file as parsed records for fast discovery metadata checks. */
export const readHeadLines = async (filePath: string, maxBytes = 16_384): Promise<Raw[]> => {
  const handle = await open(filePath, 'r');

  try {
    const { size } = await handle.stat();
    const length = Math.min(size, maxBytes);

    if (length === 0) return [];

    const buffer = Buffer.allocUnsafe(length);
    const { bytesRead } = await handle.read(buffer, 0, length, 0);

    return parseJsonLines(buffer.subarray(0, bytesRead).toString('utf8'));
  } finally {
    await handle.close();
  }
};

export const normalizeCwd = (cwd: string) => cwd.replace(/\/+$/, '') || '/';

export const encodePathSegment = (cwd: string) => normalizeCwd(cwd).replace(/[/. \t]/g, '-');

export const extractTextBlocks = (content: unknown, types = new Set(['text'])): string => {
  if (typeof content === 'string') return content.trim();

  if (!Array.isArray(content)) return '';

  return content
    .map((block) => {
      if (!isRecord(block)) return '';

      return types.has(rawText(block.type)) ? rawText(block.text) : '';
    })
    .filter(Boolean)
    .join('\n')
    .trim();
};

export const sanitizeSessionId = (raw: string): string | undefined => {
  const trimmed = raw.trim();

  if (TerminalChatSessionIdSchema.safeParse(trimmed).success) return trimmed;

  const cleaned = trimmed.replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 128);

  return TerminalChatSessionIdSchema.safeParse(cleaned).success ? cleaned : undefined;
};

export const trimTitle = (value: string | undefined): string | undefined => {
  const line = value?.trim().split('\n')[0]?.trim();

  if (!line) return undefined;

  return line.length > 100 ? `${line.slice(0, 99)}…` : line;
};

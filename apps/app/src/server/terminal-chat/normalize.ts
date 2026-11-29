import { open } from 'node:fs/promises';

import {
  IMAGE_TYPES,
  type ImageAttachment,
  MAX_IMAGE_LENGTH,
  MAX_IMAGES,
} from '@visor/shared/images/attachments';
import { isRecord, type Raw, text as rawText } from '@visor/shared/json-shape';
import {
  TERMINAL_CHAT_LIMITS,
  type TerminalChatQuestion,
  type TerminalChatQuestionItem,
  type TerminalChatQuestionOption,
  type TerminalChatQuestionSubmitMode,
  TerminalChatSessionIdSchema,
} from '@visor/shared/terminal-chat';
import { TOOL_NAMES } from '@visor/shared/tool-catalog';
import type { LiveTool, Message } from '@visor/shared/types';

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
  glob: TOOL_NAMES.find_files,
  find_by_name: TOOL_NAMES.find_files,
  Grep: TOOL_NAMES.grep,
  grep_search: TOOL_NAMES.grep,
  WebSearch: TOOL_NAMES.web_search,
  websearch: TOOL_NAMES.web_search,
  search_web: TOOL_NAMES.web_search,
  WebFetch: TOOL_NAMES.web_fetch,
  webfetch: TOOL_NAMES.web_fetch,
  web_fetch: TOOL_NAMES.web_fetch,
  Agent: TOOL_NAMES.delegate,
  Task: TOOL_NAMES.delegate,
  task: TOOL_NAMES.delegate,
  invoke_subagent: TOOL_NAMES.delegate,
  define_subagent: TOOL_NAMES.delegate,
  send_message: TOOL_NAMES.delegate,
  manage_subagents: TOOL_NAMES.list_agents,
  update_steps: TOOL_NAMES.checklist,
  todowrite: TOOL_NAMES.checklist,
  AskUserQuestion: TOOL_NAMES.ask_question,
  ask_user_question: TOOL_NAMES.ask_question,
  request_user_input: TOOL_NAMES.ask_question,
  question: TOOL_NAMES.ask_question,
};

/** Maps external harness tool names onto Visor's tool catalog while preserving MCP and unknown names. */
export const normalizeToolName = (name: string): string =>
  Object.hasOwn(TOOL_NAME_MAP, name) ? TOOL_NAME_MAP[name]! : name;

const USER_REQUEST_BLOCK = /<USER_REQUEST>\s*([\s\S]*?)\s*<\/USER_REQUEST>/i;
export const COMMAND_NAME_TAG = /<command-name>\s*([^<]+?)\s*<\/command-name>/i;
export const COMMAND_ARGS_TAG = /<command-args>\s*([\s\S]*?)\s*<\/command-args>/i;
export const LOCAL_STDOUT_TAG = /<local-command-stdout>([\s\S]*?)<\/local-command-stdout>/i;

const HARNESS_WRAPPER_TAGS = [
  /<ADDITIONAL_METADATA>[\s\S]*?<\/ADDITIONAL_METADATA>/gi,
  /<SYSTEM_MESSAGE>[\s\S]*?<\/SYSTEM_MESSAGE>/gi,
  /<CONTEXT_SUMMARY>[\s\S]*?<\/CONTEXT_SUMMARY>/gi,
  /<system-reminder>[\s\S]*?<\/system-reminder>/gi,
  /<local-command-caveat>[\s\S]*?<\/local-command-caveat>/gi,
  new RegExp(LOCAL_STDOUT_TAG.source, 'gi'),
  /<command-message>[\s\S]*?<\/command-message>/gi,
  /<ide_opened_file>[\s\S]*?<\/ide_opened_file>/gi,
  /<ide_selection>[\s\S]*?<\/ide_selection>/gi,
];

// Claude Code wraps pasted text as `<pasted_content id="…">…</pasted_content id="…">`, with the id
// on both tags.
const PASTED_CONTENT_TAG = /<\/?pasted_content\b[^>]*>\n?/g;

/** Strips XML prompt wrappers injected by agent CLIs (`<USER_REQUEST>`, `<ADDITIONAL_METADATA>`, etc.). */
export const cleanUserText = (raw: string): string => {
  const trimmed = raw.trim();

  if (!trimmed) return '';

  const extracted = USER_REQUEST_BLOCK.exec(trimmed);
  let cleaned = extracted ? extracted[1]! : trimmed;

  const commandName = COMMAND_NAME_TAG.exec(cleaned)?.[1]?.trim();

  if (commandName) {
    const commandArgs = COMMAND_ARGS_TAG.exec(cleaned)?.[1]?.trim();

    cleaned = cleaned.replace(COMMAND_NAME_TAG, '').replace(COMMAND_ARGS_TAG, '').trim();

    const slashLine = commandArgs ? `${commandName} ${commandArgs}` : commandName;

    cleaned = cleaned ? `${slashLine}\n${cleaned}` : slashLine;
  }

  for (const pattern of HARNESS_WRAPPER_TAGS) cleaned = cleaned.replace(pattern, '');

  return cleaned.replace(PASTED_CONTENT_TAG, '').trim();
};

const VALID_IMAGE_TYPES = new Set<string>(IMAGE_TYPES);
const DATA_URL_IMAGE = /^data:([^;,]+);base64,([A-Za-z0-9+/=]+)$/;

export const parseDataUrlImage = (url: string): ImageAttachment | undefined => {
  const match = DATA_URL_IMAGE.exec(url.trim());

  if (!match || match[2]!.length > MAX_IMAGE_LENGTH) return undefined;

  const mimeType = match[1]!.toLowerCase();

  if (!VALID_IMAGE_TYPES.has(mimeType)) return undefined;

  return { mimeType: mimeType as ImageAttachment['mimeType'], data: match[2]! };
};

const parseInlineImageBlock = (block: Raw): ImageAttachment | undefined => {
  const kind = rawText(block.type);

  if (kind === 'image') {
    const source = isRecord(block.source) ? block.source : block;
    const mimeType = (rawText(source.media_type) || rawText(source.mimeType)).toLowerCase();
    const data = rawText(source.data).trim();

    if (VALID_IMAGE_TYPES.has(mimeType) && data.length > 0 && data.length <= MAX_IMAGE_LENGTH)
      return { mimeType: mimeType as ImageAttachment['mimeType'], data };

    return undefined;
  }

  if (kind === 'input_image' || kind === 'image_url') {
    const url =
      rawText(block.image_url) || (isRecord(block.image_url) ? rawText(block.image_url.url) : '');

    return parseDataUrlImage(url);
  }

  return undefined;
};

export const extractImageBlocks = (content: unknown): ImageAttachment[] => {
  if (!Array.isArray(content)) return [];

  const images: ImageAttachment[] = [];

  for (const block of content) {
    if (!isRecord(block)) continue;

    const image = parseInlineImageBlock(block);

    if (image) images.push(image);

    if (images.length >= MAX_IMAGES) break;
  }

  return images;
};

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

export const openToolsToLive = (
  openTools: ReadonlyMap<string, OpenTool>,
  excludeId?: string,
): LiveTool[] =>
  [...openTools.entries()]
    .filter(([id]) => id !== excludeId)
    .map(([id, tool]) => ({
      id,
      name: tool.name,
      arguments: stringifyArguments(tool.args),
      output: '',
    }));

const parseMaybeJson = (value: unknown): unknown => {
  if (typeof value !== 'string') return value;

  const trimmed = value.trim();

  if (!trimmed || (!trimmed.startsWith('{') && !trimmed.startsWith('['))) return value;

  try {
    return JSON.parse(trimmed);
  } catch {
    return value;
  }
};

const parseQuestionOptions = (rawOptions: unknown): TerminalChatQuestionOption[] => {
  const list = parseMaybeJson(rawOptions);

  if (!Array.isArray(list)) return [];

  const options: TerminalChatQuestionOption[] = [];

  for (const entry of list) {
    if (typeof entry === 'string') {
      const label = entry.trim();

      if (label) options.push({ label });

      continue;
    }

    if (!isRecord(entry)) continue;

    const label = rawText(entry.label).trim() || rawText(entry.text).trim();

    if (!label) continue;

    const description = rawText(entry.description).trim();

    options.push(description ? { label, description } : { label });
  }

  return options;
};

const parseQuestionItem = (entry: unknown): TerminalChatQuestionItem | undefined => {
  if (!isRecord(entry)) return undefined;

  const question = rawText(entry.question).trim();

  if (!question) return undefined;

  const options = parseQuestionOptions(entry.options);

  if (options.length === 0) return undefined;

  const header = rawText(entry.header).trim();

  const multiSelect =
    entry.multiSelect === true || entry.is_multi_select === true || entry.multiple === true;

  return {
    question,
    ...(header ? { header } : {}),
    ...(multiSelect ? { multiSelect: true } : {}),
    options,
  };
};

/** Parses `ask_question`, `AskUserQuestion`, and `request_user_input` tool inputs into one shape. */
export const parseQuestionInput = (
  callId: string,
  rawArgs: unknown,
  submitMode: TerminalChatQuestionSubmitMode,
): TerminalChatQuestion | undefined => {
  const args = parseMaybeJson(rawArgs);

  if (!isRecord(args)) return undefined;

  const nested = parseMaybeJson(args.questions);
  const items: TerminalChatQuestionItem[] = [];

  if (Array.isArray(nested)) {
    for (const entry of nested) {
      const item = parseQuestionItem(entry);

      if (item) items.push(item);
    }
  } else {
    const single = parseQuestionItem(args);

    if (single) items.push(single);
  }

  return items.length > 0 ? { id: callId, submitMode, questions: items } : undefined;
};

export const clampMessageLimit = (limit: number | undefined): number => {
  if (limit === undefined || !Number.isFinite(limit)) return TERMINAL_CHAT_LIMITS.default;

  return Math.min(Math.max(Math.trunc(limit), TERMINAL_CHAT_LIMITS.min), TERMINAL_CHAT_LIMITS.max);
};

export const finalizeTranscript = (
  messages: Message[],
  tools: LiveTool[],
  maxMessages: number = TERMINAL_CHAT_LIMITS.default,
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

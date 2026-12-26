import { open } from 'node:fs/promises';

import type { LiveTool, Message } from '@visor/shared/chats/transcript';
import { IMAGE_TYPES, MAX_IMAGE_LENGTH, MAX_IMAGES } from '@visor/shared/images/attachments';
import type { ImageAttachment } from '@visor/shared/images/attachments';
import {
  TERMINAL_CHAT_LIMITS,
  TerminalChatSessionIdSchema,
} from '@visor/shared/terminal/terminal-chat';
import type {
  TerminalChatQuestion,
  TerminalChatQuestionItem,
  TerminalChatQuestionOption,
  TerminalChatQuestionSubmitMode,
} from '@visor/shared/terminal/terminal-chat';
import { TOOL_NAMES } from '@visor/shared/tools/tool-catalog';
import {
  LooseFlagSchema,
  looseList,
  LooseTextSchema,
  ObjectOrEmptySchema,
} from '@visor/shared/wire';
import * as z from 'zod/mini';

export const looseRecord = <S extends z.core.$ZodShape>(shape: S) =>
  z.pipe(ObjectOrEmptySchema, z.object(shape));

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
  Agent: TOOL_NAMES.hand_off,
  Task: TOOL_NAMES.hand_off,
  task: TOOL_NAMES.hand_off,
  invoke_subagent: TOOL_NAMES.hand_off,
  define_subagent: TOOL_NAMES.hand_off,
  send_message: TOOL_NAMES.hand_off,
  update_steps: TOOL_NAMES.checklist,
  todowrite: TOOL_NAMES.checklist,
  AskUserQuestion: TOOL_NAMES.ask,
  ask_question: TOOL_NAMES.ask,
  ask_user_question: TOOL_NAMES.ask,
  request_user_input: TOOL_NAMES.ask,
  question: TOOL_NAMES.ask,
};

export const normalizeToolName = (name: string): string =>
  (Object.hasOwn(TOOL_NAME_MAP, name) ? TOOL_NAME_MAP[name] : undefined) ?? name;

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
  /<environment_context>[\s\S]*?<\/environment_context>/gi,
  // oxlint-disable-next-line visor/comments -- how Codex writes its session file
  // Codex sends the project's AGENTS.md as a message of the user's.
  /# AGENTS\.md instructions[^\n]*\s*<INSTRUCTIONS>[\s\S]*?<\/INSTRUCTIONS>/gi,
];

// Claude Code wraps pasted text as `<pasted_content id="…">…</pasted_content id="…">`, with the id
// on both tags.
const PASTED_CONTENT_TAG = /<\/?pasted_content\b[^>]*>\n?/g;

export const cleanUserText = (raw: string): string => {
  const trimmed = raw.trim();

  if (!trimmed) return '';

  const extracted = USER_REQUEST_BLOCK.exec(trimmed);
  let cleaned = extracted?.[1] ?? trimmed;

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

const imageMimeType = (value: string) => {
  const lower = value.toLowerCase();

  return IMAGE_TYPES.find((type) => type === lower);
};

const DATA_URL_IMAGE = /^data:([^;,]+);base64,([A-Za-z0-9+/=]+)$/;

export const parseDataUrlImage = (url: string): ImageAttachment | undefined => {
  const match = DATA_URL_IMAGE.exec(url.trim());
  const rawMimeType = match?.[1];
  const data = match?.[2];

  if (!rawMimeType || !data || data.length > MAX_IMAGE_LENGTH) return undefined;

  const mimeType = imageMimeType(rawMimeType);

  if (!mimeType) return undefined;

  return { mimeType, data };
};

const ImageSourceSchema = z.object({
  media_type: LooseTextSchema,
  mimeType: LooseTextSchema,
  data: LooseTextSchema,
});

const ImageBlockSchema = looseRecord({
  ...ImageSourceSchema.shape,
  type: LooseTextSchema,
  source: z.optional(z.unknown()),
  image_url: z.catch(
    z.union([
      z.string(),
      z.pipe(
        z.object({ url: LooseTextSchema }),
        z.transform(({ url }) => url),
      ),
    ]),
    '',
  ),
});

const ImageBlocksSchema = looseList(ImageBlockSchema);

const parseInlineImageBlock = (
  block: z.output<typeof ImageBlockSchema>,
): ImageAttachment | undefined => {
  if (block.type === 'image') {
    const source = ImageSourceSchema.safeParse(block.source).data ?? block;

    const mimeType = imageMimeType(source.media_type || source.mimeType);
    const data = source.data.trim();

    if (mimeType && data.length > 0 && data.length <= MAX_IMAGE_LENGTH) {
      return { mimeType, data };
    }

    return undefined;
  }

  if (block.type === 'input_image' || block.type === 'image_url') {
    return parseDataUrlImage(block.image_url);
  }

  return undefined;
};

export const extractImageBlocks = (content: unknown): ImageAttachment[] => {
  const images: ImageAttachment[] = [];

  for (const block of ImageBlocksSchema.parse(content)) {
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

const QuestionOptionsSchema = z.catch(
  z.array(
    z.union([
      z.string(),
      looseRecord({
        label: LooseTextSchema,
        text: LooseTextSchema,
        description: LooseTextSchema,
      }),
    ]),
  ),
  [],
);

const QuestionItemSchema = z.object({
  question: LooseTextSchema,
  options: z.optional(z.unknown()),
  header: LooseTextSchema,
  multiSelect: LooseFlagSchema,
  is_multi_select: LooseFlagSchema,
  multiple: LooseFlagSchema,
});

const QuestionArgsSchema = z.object({ questions: z.optional(z.unknown()) });

const parseQuestionOptions = (rawOptions: unknown): TerminalChatQuestionOption[] => {
  const options: TerminalChatQuestionOption[] = [];

  for (const entry of QuestionOptionsSchema.parse(parseMaybeJson(rawOptions))) {
    if (typeof entry === 'string') {
      const label = entry.trim();

      if (label) options.push({ label });

      continue;
    }

    const label = entry.label.trim() || entry.text.trim();

    if (!label) continue;

    const description = entry.description.trim();

    options.push(description ? { label, description } : { label });
  }

  return options;
};

const parseQuestionItem = (raw: unknown): TerminalChatQuestionItem | undefined => {
  const entry = QuestionItemSchema.safeParse(raw).data;

  if (!entry) return undefined;

  const question = entry.question.trim();

  if (!question) return undefined;

  const options = parseQuestionOptions(entry.options);

  if (options.length === 0) return undefined;

  const header = entry.header.trim();
  const multiSelect = entry.multiSelect || entry.is_multi_select || entry.multiple;

  return {
    question,
    ...(header ? { header } : {}),
    ...(multiSelect ? { multiSelect: true } : {}),
    options,
  };
};

export const parseQuestionInput = (
  callId: string,
  rawArgs: unknown,
  submitMode: TerminalChatQuestionSubmitMode,
): TerminalChatQuestion | undefined => {
  const args = parseMaybeJson(rawArgs);
  const parsed = QuestionArgsSchema.safeParse(args);

  if (!parsed.success) return undefined;

  const nested = parseMaybeJson(parsed.data.questions);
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

const clampMessageLimit = (limit: number | undefined): number => {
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

export const parseJsonLines = <S extends z.core.$ZodType>(raw: string, schema: S) => {
  const entries: z.output<S>[] = [];

  for (const line of raw.split('\n')) {
    const trimmed = line.trim();

    if (!trimmed) continue;

    try {
      const parsed = z.safeParse(schema, JSON.parse(trimmed));

      if (parsed.success) entries.push(parsed.data);
    } catch {
      // Skip incomplete or malformed trailing JSONL lines.
    }
  }

  return entries;
};

/** Lines arriving a piece at a time, each read once. The last one is read again until its newline comes. */
export const createJsonLines = <S extends z.core.$ZodType>(schema: S) => {
  const whole: z.output<S>[] = [];
  let arriving = '';

  return {
    add: (text: string) => {
      const end = text.lastIndexOf('\n') + 1;

      if (end > 0) {
        for (const entry of parseJsonLines(arriving + text.slice(0, end), schema)) {
          whole.push(entry);
        }

        arriving = '';
      }

      arriving += text.slice(end);
    },
    entries: (): readonly z.output<S>[] => [...whole, ...parseJsonLines(arriving, schema)],
  };
};

export const readHeadLines = async <S extends z.core.$ZodType>(
  filePath: string,
  schema: S,
  maxBytes = 16_384,
): Promise<z.output<S>[]> => {
  const handle = await open(filePath, 'r');

  try {
    const { size } = await handle.stat();
    const length = Math.min(size, maxBytes);

    if (length === 0) return [];

    const buffer = Buffer.allocUnsafe(length);
    const { bytesRead } = await handle.read(buffer, 0, length, 0);

    return parseJsonLines(buffer.subarray(0, bytesRead).toString('utf8'), schema);
  } finally {
    await handle.close();
  }
};

export const normalizeCwd = (cwd: string) => cwd.replace(/\/+$/, '') || '/';

export const encodePathSegment = (cwd: string) => normalizeCwd(cwd).replaceAll(/[/. \t]/g, '-');

const TextContentSchema = z.catch(
  z.union([z.string(), z.array(looseRecord({ type: LooseTextSchema, text: LooseTextSchema }))]),
  [],
);

export const extractTextBlocks = (content: unknown, types = new Set(['text'])): string => {
  const parsed = TextContentSchema.parse(content);

  if (typeof parsed === 'string') return parsed.trim();

  return parsed
    .map((block) => (types.has(block.type) ? block.text : ''))
    .filter(Boolean)
    .join('\n')
    .trim();
};

export const sanitizeSessionId = (raw: string): string | undefined => {
  const trimmed = raw.trim();

  if (TerminalChatSessionIdSchema.safeParse(trimmed).success) return trimmed;

  const cleaned = trimmed.replaceAll(/[^a-zA-Z0-9._-]/g, '_').slice(0, 128);

  return TerminalChatSessionIdSchema.safeParse(cleaned).success ? cleaned : undefined;
};

export const trimTitle = (value: string | undefined): string | undefined => {
  const line = value?.trim().split('\n')[0]?.trim();

  if (!line) return undefined;

  return line.length > 100 ? `${line.slice(0, 99)}…` : line;
};

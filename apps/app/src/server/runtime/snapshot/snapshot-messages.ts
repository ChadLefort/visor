import { CompactionEntry } from '@earendil-works/pi-durable';
import type { EntryRecord } from '@earendil-works/pi-durable';
import {
  LinkedWaitingSchema,
  RUN_STATES,
  RunPeerSchema,
  WorkflowContextSchema,
} from '@visor/shared/chats/ticket';
import { CouncilReportSchema } from '@visor/shared/chats/transcript';
import type { Message } from '@visor/shared/chats/transcript';
import { readSendMessage } from '@visor/shared/composer/send-notes';
import {
  agentImagePath,
  ImageAttachmentSchema,
  ticketImagePath,
} from '@visor/shared/images/attachments';
import type { ImageAttachment, MessageImage } from '@visor/shared/images/attachments';
import { ShellCommandSchema } from '@visor/shared/terminal/shell-command';
import type { ShellCommand } from '@visor/shared/terminal/shell-command';
import { TOOL_NAMES } from '@visor/shared/tools/tool-catalog';
import * as z from 'zod/mini';

import { turnMessages } from '~/server/antigravity/messages';
import { TICKET_CONTEXT_ENTRY } from '~/server/chats/links';
import { SHELL_CONTEXT_ENTRY, SHELL_ENTRY } from '~/server/conversation-shell/documents';
import { COUNCIL_REPORT_ENTRY } from '~/server/council/documents';
import { readImageDimensions } from '~/server/images/dimensions';
import type { ImageDimensions } from '~/server/images/dimensions';
import { MCP_CALL_ENTRY, mcpCallMessages } from '~/server/mcp/call-entry';
import { RUN_REPORT_ENTRY } from '~/server/orchestration/documents';
import { userText, WORKFLOW_ENTRY } from '~/server/workflow/documents';
import { AGENT_REPORT_ENTRY } from '~/server/workflow/subagents/documents';

type ModelMessage = NonNullable<EntryRecord['model']>[number];

export type TranscriptOptions = {
  thinking?: boolean;
  imageRefsKey?: string;
  imageRefsAgentId?: string;
};

const assistantMessages = (
  message: Extract<ModelMessage, { role: 'assistant' }>,
  id: string,
  { thinking = false }: TranscriptOptions,
) =>
  message.content.flatMap((block, index): Message[] => {
    if (block.type === 'text') {
      return [{ id: `${id}:${index}`, role: 'assistant', text: block.text }];
    }

    // A redacted block holds only the provider's encrypted payload, so it has nothing to show.
    if (block.type === 'thinking') {
      return thinking && !block.redacted && block.thinking.trim()
        ? [{ id: `${id}:${index}`, role: 'assistant', text: '', thinking: block.thinking.trim() }]
        : [];
    }

    if (block.type === 'toolCall' && block.name === TOOL_NAMES.antigravity) return [];

    if (block.type === 'toolCall') {
      return [
        {
          id: `${id}:${index}`,
          role: 'tool',
          text: '',
          toolName: block.name,
          toolCallId: block.id,
          toolPhase: 'call',
          toolArguments: JSON.stringify(block.arguments),
        },
      ];
    }

    return [];
  });

// Image data is returned separately, so tool output text only notes that an image was there.
const messageText = (message: Exclude<ModelMessage, { role: 'system' | 'assistant' }>) => {
  if (message.role === 'toolResult') {
    return JSON.stringify(
      message.content.map((block) =>
        block.type === 'image' ? { type: 'image', mimeType: block.mimeType } : block,
      ),
    );
  }

  return userText(message.content);
};

const messageImages = (message: ModelMessage): ImageAttachment[] =>
  (message.role === 'user' || message.role === 'toolResult') && typeof message.content !== 'string'
    ? message.content.flatMap((block) => {
        if (block.type !== 'image') return [];

        const image = ImageAttachmentSchema.safeParse({
          mimeType: block.mimeType,
          data: block.data,
        });

        return image.success ? [image.data] : [];
      })
    : [];

export const entryImages = (entry: EntryRecord): ImageAttachment[] =>
  (entry.model ?? []).flatMap(messageImages);

// oxlint-disable-next-line visor/comments
// Storage hands back freshly parsed entries on every read, so sizes are cached by entry and
// picture rather than by object. Entries never change, but ids repeat across storages in one
// process (tests), so the data length guards against a stale hit.
const MAX_CACHED_DIMENSIONS = 2000;
const knownDimensions = new Map<string, ImageDimensions | null>();

const cachedDimensions = (key: string, data: string): ImageDimensions | undefined => {
  const known = knownDimensions.get(key);

  if (known !== undefined) return known ?? undefined;

  const found = readImageDimensions(data);

  if (knownDimensions.size >= MAX_CACHED_DIMENSIONS) {
    knownDimensions.delete(knownDimensions.keys().next().value ?? '');
  }

  knownDimensions.set(key, found ?? null);

  return found;
};

const toMessageImage = (
  image: ImageAttachment,
  entryId: EntryRecord['id'],
  imageIndex: number,
  options: Pick<TranscriptOptions, 'imageRefsKey' | 'imageRefsAgentId'>,
): MessageImage => {
  if (!options.imageRefsKey) return image;

  const scope = options.imageRefsAgentId ? `agent:${options.imageRefsAgentId}:` : '';

  const size = cachedDimensions(
    `${scope}${entryId}:${imageIndex}:${image.data.length}`,
    image.data,
  );

  if (!size) return image;

  return {
    mimeType: image.mimeType,
    url: options.imageRefsAgentId
      ? agentImagePath(options.imageRefsKey, options.imageRefsAgentId, entryId, imageIndex)
      : ticketImagePath(options.imageRefsKey, entryId, imageIndex),
    width: size.width,
    height: size.height,
  };
};

export const TRANSCRIPT_PAGE = 200;

// Snapshots go to every open page, so a patch bigger than this falls back to the call's own text.
const MAX_PATCH_LENGTH = 100_000;

// The edit tool records the real patch, which the call's own snippets can't give line numbers for.
const ToolEditSchema = z.object({
  patch: z.string().check(z.maxLength(MAX_PATCH_LENGTH)),
  firstChangedLine: z.catch(z.optional(z.number()), undefined),
});

const toolEdit = (message: Extract<ModelMessage, { role: 'toolResult' }>) => {
  const details = ToolEditSchema.safeParse(message.details);

  if (!details.success) return {};

  const { patch, firstChangedLine: line } = details.data;

  return { toolEdit: { patch, ...(line === undefined ? {} : { line }) } };
};

type Origin = Pick<Message, 'source' | 'agent' | 'workflow' | 'instance' | 'run' | 'council'>;

const RunReportDataSchema = z.object({
  run: z.string(),
  title: z.string(),
  state: z.enum(RUN_STATES),
  waiting: z.optional(LinkedWaitingSchema),
  instance: z.optional(RunPeerSchema),
});

const AgentReportDataSchema = z.object({
  name: z.catch(z.optional(z.string()), undefined),
  agent: z.optional(z.unknown()),
});

// A report from a chat on a linked instance names that chat by its address there, which starts
// with the instance's own; a subagent's names it by its id.
const instanceOf = (agent: unknown) => {
  if (typeof agent !== 'string' || !/^(https?:\/\/|\/in-vm\/)/.test(agent)) return {};

  const at = agent.lastIndexOf('/chat/');

  return at > 0 ? { instance: agent.slice(0, at) } : {};
};

const originOf = (entry: EntryRecord): Origin | undefined => {
  if (entry.kind === WORKFLOW_ENTRY) {
    const parsed = WorkflowContextSchema.safeParse(entry.data);

    return { source: 'workflow', ...(parsed.success ? { workflow: parsed.data } : {}) };
  }

  if (entry.kind === RUN_REPORT_ENTRY) {
    const data = RunReportDataSchema.safeParse(entry.data);

    if (!data.success) return { source: 'agent', agent: 'Run' };

    const { run: key, ...run } = data.data;

    return { source: 'agent', agent: run.title, run: { key, ...run } };
  }

  if (entry.kind === COUNCIL_REPORT_ENTRY) {
    const data = CouncilReportSchema.safeParse(entry.data);

    return data.success
      ? { source: 'agent', agent: `Council: ${data.data.name}`, council: data.data }
      : { source: 'agent', agent: 'Council' };
  }

  if (entry.kind !== AGENT_REPORT_ENTRY) return undefined;

  const data = AgentReportDataSchema.safeParse(entry.data).data;

  return {
    source: 'agent',
    agent: data?.name ?? 'Subagent',
    ...instanceOf(data?.agent),
  };
};

const reportBody = (text: string) => {
  const start = text.indexOf('\n\n');

  return start === -1 ? text : text.slice(start + 2);
};

const modelMessages = (
  message: ModelMessage,
  id: string,
  entry: EntryRecord,
  imageOffset: number,
  options: TranscriptOptions,
): { messages: Message[]; imageCount: number } => {
  const origin = originOf(entry);

  if (message.role === 'system') return { messages: [], imageCount: 0 };

  if (message.role === 'assistant') {
    return { messages: assistantMessages(message, id, options), imageCount: 0 };
  }

  if (message.role === 'toolResult' && message.toolName === TOOL_NAMES.antigravity) {
    return { messages: turnMessages(message.details, id), imageCount: 0 };
  }

  const raw = messageText(message);
  const text = message.role === 'user' && origin?.source === 'agent' ? reportBody(raw) : raw;
  const foundImages = messageImages(message);

  const images = foundImages.map((item, index) =>
    toMessageImage(item, entry.id, imageOffset + index, options),
  );

  const sent = message.role === 'user' && !origin ? readSendMessage(text, entry) : { text };

  return {
    imageCount: foundImages.length,
    messages: [
      {
        id,
        role: message.role === 'toolResult' ? 'tool' : message.role,
        ...sent,
        ...(message.role === 'toolResult'
          ? {
              toolName: message.toolName,
              toolCallId: message.toolCallId,
              toolPhase: 'result',
              error: message.isError,
              ...toolEdit(message),
            }
          : {}),
        ...(message.role === 'user' && origin ? origin : {}),
        ...(images.length ? { images } : {}),
      },
    ],
  };
};

export const messageIdOf = (entry: EntryRecord['id'], index = 0) => `${entry}:${index}`;

const modelEntryMessages = (entry: EntryRecord, options: TranscriptOptions): Message[] => {
  const messages: Message[] = [];
  let imageOffset = 0;

  for (const [index, message] of (entry.model ?? []).entries()) {
    const built = modelMessages(message, messageIdOf(entry.id, index), entry, imageOffset, options);

    imageOffset += built.imageCount;
    messages.push(...built.messages);
  }

  return messages;
};

const entryMessages = (entry: EntryRecord, options: TranscriptOptions): Message[] => {
  if (
    entry.kind === SHELL_CONTEXT_ENTRY ||
    entry.kind === TICKET_CONTEXT_ENTRY ||
    entry.kind === SHELL_ENTRY
  ) {
    return [];
  }

  if (CompactionEntry.is(entry)) {
    return [{ id: `${entry.id}:compacted`, role: 'system', text: 'Conversation compacted' }];
  }

  return entry.kind === MCP_CALL_ENTRY
    ? mcpCallMessages(entry)
    : modelEntryMessages(entry, options);
};

export type EntryMessages = {
  id: EntryRecord['id'];
  messages: Message[];
  command?: ShellCommand;
};

export const readEntryMessages = (
  entry: EntryRecord,
  options: TranscriptOptions = {},
): EntryMessages => {
  const command =
    entry.kind === SHELL_ENTRY ? ShellCommandSchema.safeParse(entry.data).data : undefined;

  return {
    id: entry.id,
    messages: entryMessages(entry, options),
    ...(command ? { command } : {}),
  };
};

export const snapshotMessages = (
  entries: readonly EntryRecord[],
  options: TranscriptOptions = {},
): Message[] => entries.toReversed().flatMap((entry) => entryMessages(entry, options));

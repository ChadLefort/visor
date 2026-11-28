import type { EntryRecord } from '@earendil-works/pi-durable';
import { ImageAttachmentSchema } from '@visor/shared/images/attachments';
import { readSendMessage } from '@visor/shared/send-notes';
import type { ShellCommand } from '@visor/shared/shell-command';
import { TOOL_NAMES } from '@visor/shared/tool-catalog';
import {
  CouncilReportSchema,
  LinkedWaitingSchema,
  type Message,
  RUN_STATES,
  RunPeerSchema,
  WorkflowContextSchema,
} from '@visor/shared/types';
import * as z from 'zod/mini';

import { turnMessages } from '~/server/antigravity/messages';
import { TICKET_CONTEXT_ENTRY } from '~/server/chats/links';
import { SHELL_CONTEXT_ENTRY, SHELL_ENTRY } from '~/server/conversation-shell/documents';
import { COUNCIL_REPORT_ENTRY } from '~/server/council/documents';
import { MCP_CALL_ENTRY, mcpCallMessages } from '~/server/mcp/call-entry';
import { RUN_REPORT_ENTRY } from '~/server/orchestration/documents';
import { userText, WORKFLOW_ENTRY } from '~/server/workflow/documents';
import { AGENT_REPORT_ENTRY } from '~/server/workflow/subagents/documents';

type ModelMessage = NonNullable<EntryRecord['model']>[number];

/** What a transcript's messages carry beyond what every reader gets. */
export type TranscriptOptions = {
  /** The model's thinking, as the owner turned it on in Settings. */
  thinking?: boolean;
};

const assistantMessages = (
  message: Extract<ModelMessage, { role: 'assistant' }>,
  id: string,
  { thinking = false }: TranscriptOptions,
) =>
  message.content.flatMap((block, index): Message[] => {
    if (block.type === 'text')
      return [{ id: `${id}:${index}`, role: 'assistant', text: block.text }];

    // A redacted block holds only the provider's encrypted payload, so it has nothing to show.
    if (block.type === 'thinking')
      return thinking && !block.redacted && block.thinking.trim()
        ? [{ id: `${id}:${index}`, role: 'assistant', text: '', thinking: block.thinking.trim() }]
        : [];

    // The turn's own steps stand in for this call, from its result.
    if (block.type === 'toolCall' && block.name === TOOL_NAMES.antigravity) return [];

    if (block.type === 'toolCall')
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

    return [];
  });

// Image data is returned separately, so tool output text only notes that an image was there.
const messageText = (message: Exclude<ModelMessage, { role: 'system' | 'assistant' }>) => {
  if (message.role === 'toolResult')
    return JSON.stringify(
      message.content.map((block) =>
        block.type === 'image' ? { type: 'image', mimeType: block.mimeType } : block,
      ),
    );

  return userText(message.content);
};

const messageImages = (message: ModelMessage) =>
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

/** How many entries a transcript's latest page holds, and what reading its latest state reads. */
export const TRANSCRIPT_PAGE = 200;

// Snapshots go to every open page, so a patch bigger than this falls back to the call's own text.
const MAX_PATCH_LENGTH = 100_000;

// The edit tool records the real patch, which the call's own snippets can't give line numbers for.
const toolEdit = (message: Extract<ModelMessage, { role: 'toolResult' }>) => {
  const details: unknown = message.details;

  if (typeof details !== 'object' || details === null) return {};

  const { patch, firstChangedLine: line } = details as {
    patch?: unknown;
    firstChangedLine?: unknown;
  };

  if (typeof patch !== 'string' || patch.length > MAX_PATCH_LENGTH) return {};

  return { toolEdit: { patch, ...(typeof line === 'number' ? { line } : {}) } };
};

type Origin = Pick<Message, 'source' | 'agent' | 'workflow' | 'instance' | 'run' | 'council'>;

// What a run's report entry keeps about the run, as the watcher writes it.
const RunReportDataSchema = z.object({
  run: z.string(),
  title: z.string(),
  state: z.enum(RUN_STATES),
  waiting: z.optional(LinkedWaitingSchema),
  instance: z.optional(RunPeerSchema),
});

// A report from a chat on a linked instance names that chat by its address there, which starts
// with the instance's own; a subagent's names it by its id.
const instanceOf = (agent: unknown) => {
  if (typeof agent !== 'string' || !/^https?:\/\//.test(agent)) return {};

  const at = agent.lastIndexOf('/chat/');

  return at > 0 ? { instance: agent.slice(0, at) } : {};
};

// Who an input came from, when it wasn't the owner: the app's stage instructions, or a background
// subagent or linked instance whose report starts with a line for the model that the transcript
// leaves out.
const originOf = (entry: EntryRecord): Origin | undefined => {
  if (entry.kind === WORKFLOW_ENTRY) {
    const parsed = WorkflowContextSchema.safeParse(entry.data);

    return { source: 'workflow', ...(parsed.success ? { workflow: parsed.data } : {}) };
  }

  // A run's report shows under its title, like a subagent's under its name, and says which run.
  if (entry.kind === RUN_REPORT_ENTRY) {
    const data = RunReportDataSchema.safeParse(entry.data);

    if (!data.success) return { source: 'agent', agent: 'Run' };

    const { run: key, ...run } = data.data;

    return { source: 'agent', agent: run.title, run: { key, ...run } };
  }

  // A council's report shows under the council's name, and says which run it closes.
  if (entry.kind === COUNCIL_REPORT_ENTRY) {
    const data = CouncilReportSchema.safeParse(entry.data);

    return data.success
      ? { source: 'agent', agent: `Council: ${data.data.name}`, council: data.data }
      : { source: 'agent', agent: 'Council' };
  }

  if (entry.kind !== AGENT_REPORT_ENTRY) return undefined;

  const data = entry.data as { name?: unknown; agent?: unknown } | undefined;

  return {
    source: 'agent',
    agent: typeof data?.name === 'string' ? data.name : 'Subagent',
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
  options: TranscriptOptions,
): Message[] => {
  const origin = originOf(entry);

  if (message.role === 'system') return [];

  if (message.role === 'assistant') return assistantMessages(message, id, options);

  if (message.role === 'toolResult' && message.toolName === TOOL_NAMES.antigravity)
    return turnMessages(message.details, id);

  const raw = messageText(message);
  const text = message.role === 'user' && origin?.source === 'agent' ? reportBody(raw) : raw;
  const images = messageImages(message);
  const sent = message.role === 'user' && !origin ? readSendMessage(text, entry) : { text };

  return [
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
  ];
};

export const snapshotMessages = (
  entries: readonly EntryRecord[],
  shells: Record<string, ShellCommand> = {},
  options: TranscriptOptions = {},
): Message[] =>
  [...entries].reverse().flatMap((entry) => {
    if (entry.kind === SHELL_CONTEXT_ENTRY || entry.kind === TICKET_CONTEXT_ENTRY) return [];

    if (entry.kind === MCP_CALL_ENTRY) return mcpCallMessages(entry);

    if (entry.kind === SHELL_ENTRY) {
      const shell = shells[String(entry.id)];

      return shell
        ? [{ id: String(entry.id), role: 'user' as const, text: shell.command, shell }]
        : [];
    }

    return (entry.model ?? []).flatMap((message, index) =>
      modelMessages(message, `${entry.id}:${index}`, entry, options),
    );
  });

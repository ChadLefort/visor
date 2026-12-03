import { TurnDetailsSchema } from '@visor/shared/agents/agent-turn';
import type { TurnStep } from '@visor/shared/agents/agent-turn';
import { AGENT_MCP_SERVER, leavesVisor } from '@visor/shared/tools/agent-mcp';
import { TOOL_NAMES } from '@visor/shared/tools/tool-catalog';
import type { LiveTool, Message } from '@visor/shared/types';
import { JsonObjectSchema } from '@visor/shared/wire';
import * as z from 'zod';

type ToolStep = Extract<TurnStep, { type: 'tool' }>;

const OptionalTextSchema = z.string().optional().catch(undefined);

const StepInputSchema = z.object({
  path: OptionalTextSchema,
  file_path: OptionalTextSchema,
  command: OptionalTextSchema,
  pattern: OptionalTextSchema,
  query: OptionalTextSchema,
  url: OptionalTextSchema,
});

// oxlint-disable-next-line visor/comments
// agy titles an MCP call `<server>_<tool>`.
export const visorTool = (title: string) => {
  const name = title.startsWith(`${AGENT_MCP_SERVER}_`)
    ? title.slice(AGENT_MCP_SERVER.length + 1)
    : '';

  return leavesVisor(name) ? name : undefined;
};

const visorCall = (step: ToolStep) => {
  const input = step.input ?? {};
  const fields = StepInputSchema.parse(input);
  const path = step.path ?? fields.path ?? fields.file_path;

  switch (step.kind) {
    case 'execute':
      return { name: TOOL_NAMES.bash, args: { command: fields.command ?? step.title } };
    case 'read':
      return { name: TOOL_NAMES.read, args: { path: path ?? step.title } };
    case 'edit':
    case 'delete':
    case 'move':
      return step.edits
        ? {
            name: TOOL_NAMES.edit,
            args: {
              path: path ?? step.title,
              edits: step.edits.map(({ before, after }) => ({ oldText: before, newText: after })),
            },
          }
        : undefined;
    case 'search':
      return {
        name: TOOL_NAMES.grep,
        args: {
          pattern: fields.pattern ?? fields.query ?? step.title,
          ...(path ? { path } : {}),
        },
      };
    case 'fetch':
      return { name: TOOL_NAMES.web_fetch, args: { url: fields.url ?? step.title } };
    default: {
      const name = visorTool(step.title);

      // oxlint-disable-next-line visor/comments
      // agy nests what an MCP call was called with under `arguments`.
      return name
        ? { name, args: JsonObjectSchema.safeParse(input.arguments).data ?? input }
        : undefined;
    }
  }
};

const named = (step: TurnStep) => {
  if (step.type === 'plan') {
    return {
      name: TOOL_NAMES.checklist,
      args: {
        items: step.entries.map(({ content, status }, index) => ({
          id: String(index + 1),
          subject: content,
          status,
        })),
      },
      text: `Saved ${step.entries.length} items.`,
      failed: false,
    };
  }

  const shown = visorCall(step) ?? {
    name: `mcp__antigravity__${step.kind.replaceAll(/[^A-Za-z0-9_-]/g, '_')}`,
    args: { title: step.title },
  };

  return { ...shown, text: step.output ?? '', failed: step.status === 'failed' };
};

const readTurn = (details: unknown) => {
  const parsed = TurnDetailsSchema.safeParse(details);

  return parsed.success ? parsed.data : undefined;
};

export const turnMessages = (details: unknown, id: string): Message[] =>
  (readTurn(details)?.steps ?? []).flatMap((step, index): Message[] => {
    const shown = named(step);
    const callId = `${id}:${index}`;

    return [
      {
        id: `${callId}:call`,
        role: 'tool',
        text: '',
        toolName: shown.name,
        toolCallId: callId,
        toolPhase: 'call',
        toolArguments: JSON.stringify(shown.args),
      },
      {
        id: `${callId}:result`,
        role: 'tool',
        text: JSON.stringify([{ type: 'text', text: shown.text }]),
        toolName: shown.name,
        toolCallId: callId,
        toolPhase: 'result',
        error: shown.failed,
      },
    ];
  });

export const readTurnPending = (details: unknown) => readTurn(details)?.pending;

export const readPending = (running: readonly { name: string; details?: unknown }[]) => {
  const turn = running.find((tool) => tool.name === TOOL_NAMES.antigravity);

  return turn ? readTurnPending(turn.details) : undefined;
};

export const turnTools = (details: unknown, id: string): LiveTool[] =>
  (readTurn(details)?.steps ?? []).map((step, index) => {
    const shown = named(step);

    return {
      id: `${id}:${index}`,
      name: shown.name,
      arguments: JSON.stringify(shown.args),
      output: shown.text,
    };
  });

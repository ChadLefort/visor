import { AGENT_MCP_SERVER, handedOut } from '@visor/shared/agent-mcp';
import { TurnDetailsSchema, type TurnStep } from '@visor/shared/agent-turn';
import { isRecord } from '@visor/shared/json-shape';
import { TOOL_NAMES } from '@visor/shared/tool-catalog';
import type { LiveTool, Message } from '@visor/shared/types';

type ToolStep = Extract<TurnStep, { type: 'tool' }>;

const text = (value: unknown) => (typeof value === 'string' ? value : undefined);

// What Antigravity reports of a call, as the Visor tool whose card shows it best: one mapping for
// every client, which draw Visor's tools already. A call that fits none shows as a plain tool.
const visorCall = (step: ToolStep) => {
  const input = step.input ?? {};
  const path = step.path ?? text(input.path) ?? text(input.file_path);

  switch (step.kind) {
    case 'execute':
      return { name: TOOL_NAMES.bash, args: { command: text(input.command) ?? step.title } };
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
          pattern: text(input.pattern) ?? text(input.query) ?? step.title,
          ...(path ? { path } : {}),
        },
      };
    case 'fetch':
      return { name: TOOL_NAMES.web_fetch, args: { url: text(input.url) ?? step.title } };
    default: {
      // agy titles an MCP call `<server>_<tool>` and nests what it was called with under `arguments`.
      const name = step.title.startsWith(`${AGENT_MCP_SERVER}_`)
        ? step.title.slice(AGENT_MCP_SERVER.length + 1)
        : '';

      return handedOut(name)
        ? { name, args: isRecord(input.arguments) ? input.arguments : input }
        : undefined;
    }
  }
};

const named = (step: TurnStep) => {
  if (step.type === 'plan')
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

    if (!shown) return [];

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

export const readPending = (running: readonly { name: string; details?: unknown }[]) => {
  const turn = running.find((tool) => tool.name === TOOL_NAMES.antigravity);

  return turn ? readTurn(turn.details)?.pending : undefined;
};

export const turnTools = (details: unknown, id: string): LiveTool[] =>
  (readTurn(details)?.steps ?? []).flatMap((step, index) => {
    const shown = named(step);

    return shown
      ? [
          {
            id: `${id}:${index}`,
            name: shown.name,
            arguments: JSON.stringify(shown.args),
            output: shown.text,
          },
        ]
      : [];
  });

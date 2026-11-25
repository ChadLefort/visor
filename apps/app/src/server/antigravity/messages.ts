import { PERMISSION_TOOL, type PermissionRequest } from '@visor/shared/agent-access';
import { TurnDetailsSchema, type TurnStep } from '@visor/shared/agent-turn';
import type { LiveTool, Message } from '@visor/shared/types';

// A Visor tool Antigravity used shows as that tool; its own tools as the tools of an MCP server.
const toolName = (step: Extract<TurnStep, { type: 'tool' }>) =>
  step.kind === 'visor'
    ? step.title
    : `mcp__antigravity__${step.kind.replaceAll(/[^A-Za-z0-9_-]/g, '_')}`;

const named = (step: TurnStep) =>
  step.type === 'tool'
    ? {
        name: toolName(step),
        text: step.output ?? '',
        args: { title: step.title },
        failed: step.status === 'failed',
      }
    : step.type === 'plan'
      ? {
          name: 'mcp__antigravity__plan',
          text: step.entries.map(({ content, status }) => `[${status}] ${content}`).join('\n'),
          args: {},
          failed: false,
        }
      : undefined;

/** What a turn's details read as: Antigravity's steps, or nothing for a result that isn't a turn's. */
export const readTurn = (details: unknown) => {
  const parsed = TurnDetailsSchema.safeParse(details);

  return parsed.success ? parsed.data : undefined;
};

/** Each step of a finished turn as the tool call and result a chat shows. */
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

/** A question waiting on the owner, as the live tool the page asks it from. */
export const waitingTool = (request: PermissionRequest): LiveTool => ({
  id: request.id,
  name: PERMISSION_TOOL,
  arguments: JSON.stringify(request),
  output: '',
});

/** The steps of a turn still running, as live tools. */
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

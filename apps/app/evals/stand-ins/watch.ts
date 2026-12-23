import { defineExtension, hook, ToolTask } from '@earendil-works/pi-durable';
import type { ToolExecutionResult, ToolHookCall } from '@earendil-works/pi-durable';

import type { Call } from '../chats/case';
import type { StandIns } from './stand-ins';

const SHOWN_ERROR = 300;

const idOf = ({ id, parent }: ToolHookCall) => `${parent?.taskId ?? ''}/${id}`;

const errorOf = ({ output = [], diagnostics = [] }: ToolExecutionResult) =>
  [
    ...output.map((item) => (item.type === 'text' ? item.text : '')),
    ...diagnostics.map(({ message }) => message),
  ]
    .join(' ')
    .replaceAll(/\s+/g, ' ')
    .trim()
    .slice(0, SHOWN_ERROR);

const said = (text: string, isError = false): ToolExecutionResult => ({
  output: [{ type: 'text', text }],
  ...(isError ? { isError } : {}),
});

export const createWatch = (standInFor: StandIns) => {
  const calls: Call[] = [];
  const noted = new Map<string, Call>();
  const standing = new Map<string, NonNullable<ReturnType<StandIns>>>();

  const note = (call: ToolHookCall) => {
    const found = noted.get(idOf(call));

    if (found) return found;

    const made: Call = {
      name: call.name,
      args: call.arguments,
      via: call.parent ? 'script' : 'model',
    };

    noted.set(idOf(call), made);
    calls.push(made);

    return made;
  };

  const answer = async (call: ToolHookCall) => {
    const standIn = standing.get(idOf(call));

    if (!standIn) return undefined;

    try {
      return said(await standIn(call.arguments));
    } catch (error) {
      return said(error instanceof Error ? error.message : String(error), true);
    }
  };

  const extension = defineExtension({
    name: 'evals.watch',
    hooks: [
      hook(ToolTask, {
        beforeTool: (call) => {
          note(call);

          const standIn = standInFor({ name: call.name, args: call.arguments });

          if (!standIn) return undefined;

          standing.set(idOf(call), standIn);

          // oxlint-disable-next-line visor/comments -- a Pi Durable hook can stop a tool here but only answer for it in afterTool
          // Blocking keeps the real tool from running, and afterTool puts the answer in.
          return { block: 'a stand-in answers this' };
        },
        afterTool: async (call, result) => {
          const made = note(call);
          const answered = (await answer(call)) ?? result;

          if (answered.isError) made.error = errorOf(answered);

          return answered;
        },
      }),
    ],
  });

  return {
    extension,
    calls: () => calls,
    forget: () => {
      calls.length = 0;
    },
  };
};

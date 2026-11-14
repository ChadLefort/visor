import type { Context } from '@earendil-works/chord/context';
import {
  type Cursor,
  type EntryRecord,
  hook,
  type HookApi,
  type ToolDiagnostic,
  ToolResultEntry,
  ToolTask,
} from '@earendil-works/pi-durable';

// The diagnostic Pi Durable gives a call a `beforeTool` hook refused.
export const BLOCKED = 'blocked';

/** The diagnostic on the result whose refusal ended the turn. */
export const REPEATED_BLOCK = 'repeated_block';

/** Blocks of one tool in a row that end the turn: past this, refusing again only loops. */
export const BLOCK_LIMIT = 3;

const isBlock = (diagnostics: readonly ToolDiagnostic[] | undefined) =>
  diagnostics?.some((diagnostic) => diagnostic.code === BLOCKED) === true;

// Anything said to the model starts a turn: the owner's message, stage instructions or a report.
const startsTurn = (entry: EntryRecord) =>
  entry.model?.some((message) => message.role === 'user') === true;

/**
 * How many of `tool`'s latest results in this turn were blocked, newest first, until one that
 * wasn't. Read from the conversation's own entries, so a restart or a replay counts the same.
 */
export const blockedInARow = async (tool: string, api: HookApi, context: Context) => {
  let cursor: Cursor | undefined;
  let count = 0;

  do {
    const page = await api.entries({ order: 'descending' }, 20, cursor, context);

    for (const entry of page.items) {
      if (startsTurn(entry)) return count;

      if (!ToolResultEntry.is(entry) || entry.model?.[0]?.role !== 'toolResult') continue;

      if (entry.model[0].toolName !== tool) continue;

      if (!isBlock(entry.data.diagnostics)) return count;

      count++;
    }

    cursor = page.next;
  } while (cursor);

  return count;
};

const ENDED = `Blocked ${BLOCK_LIMIT} times in a row, so Visor ended the turn here.`;

// A model that keeps making a call a hook refuses would otherwise run until the owner stops it.
export const repeatedBlocksHook = hook(ToolTask, {
  afterTool: async (call, result, api, context) => {
    if (call.parent || !isBlock(result.diagnostics)) return undefined;

    if ((await blockedInARow(call.name, api, context)) < BLOCK_LIMIT - 1) return undefined;

    return {
      ...result,
      diagnostics: [
        ...(result.diagnostics ?? []),
        { severity: 'error', code: REPEATED_BLOCK, message: ENDED },
      ],
      control: { terminate: true },
    };
  },
});

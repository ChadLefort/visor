import {
  AssistantEntry,
  type ConversationId,
  type Cursor,
  type EntryId,
  type EntryRecord,
  type SettledSubmissionRecord,
  ToolResultEntry,
  type Tx,
} from '@earendil-works/pi-durable';

import { BLOCK_LIMIT, BLOCKED, REPEATED_BLOCK } from '../repeated-blocks';

const saidIn = (entry: EntryRecord | undefined) =>
  (entry?.model ?? [])
    .flatMap((message) =>
      message.role !== 'assistant'
        ? []
        : message.content.flatMap((block) => (block.type === 'text' ? [block.text] : [])),
    )
    .join('\n')
    .trim();

// Pi Durable's words before a hook's refusal.
const BLOCKED_PREFIX = 'Tool call blocked: ';

type LastCall = { tool: string; refusal?: string };

// The call a turn ended on, and the rule that refused it when Visor's backstop ended the turn.
const lastCall = (entry: EntryRecord): LastCall | undefined => {
  if (!ToolResultEntry.is(entry) || entry.model?.[0]?.role !== 'toolResult') return undefined;

  const tool = entry.model[0].toolName;
  const { diagnostics } = entry.data;

  if (!diagnostics.some((diagnostic) => diagnostic.code === REPEATED_BLOCK)) return { tool };

  const blocked = diagnostics.find((diagnostic) => diagnostic.code === BLOCKED)?.message ?? '';

  return {
    tool,
    refusal: blocked.startsWith(BLOCKED_PREFIX) ? blocked.slice(BLOCKED_PREFIX.length) : blocked,
  };
};

/**
 * What the subagent's turn since `from` ended on, and the last thing it said, read newest first
 * until it said something.
 */
const readTurn = async (tx: Tx, child: ConversationId, from: EntryId) => {
  let cursor: Cursor | undefined;
  let ended: LastCall | undefined;
  let last = true;

  do {
    const page = await tx.scanEntries(
      { conversationId: child, minEntryId: from, order: 'descending' },
      20,
      cursor,
    );

    for (const entry of page.items) {
      // Bookkeeping entries carry nothing the model saw, so the turn ended on the newest that does.
      if (!entry.model) continue;

      if (last) ended = lastCall(entry);

      last = false;

      const said = AssistantEntry.is(entry) ? saidIn(entry) : '';

      if (said) return { ended, said };
    }

    cursor = page.next;
  } while (cursor);

  return { ended, said: '' };
};

const detailText = (detail: unknown) =>
  typeof detail === 'string' && detail.trim() ? `: ${detail.trim().slice(0, 500)}` : '';

// Why a run ended without an answer, from Pi Durable's reason, in words the primary can act on.
const unansweredText = (reason: string, detail: unknown) => {
  if (reason === 'aborted')
    return 'The subagent was stopped before it answered, so its work may be unfinished.';

  if (reason === 'reset') return "The subagent's conversation was reset before it answered.";

  if (reason === 'model_error' || reason === 'no_model')
    return `The subagent hit an error before it answered${detailText(detail)}.`;

  if (reason === 'turn_limit')
    return 'The subagent ran out of tool rounds before it answered. Give it a smaller assignment.';

  if (reason === 'interrupted' || reason === 'restart_limit')
    return 'Visor restarted while the subagent worked and its run could not go on, so it never answered.';

  return `The subagent's run could not go on (${reason}), so it never answered.`;
};

const endedText = (ended: LastCall | undefined) => {
  if (ended?.refusal !== undefined)
    return `The subagent's ${ended.tool} calls were refused ${BLOCK_LIMIT} times in a row, so Visor ended its turn before it answered. The last refusal: ${ended.refusal} Delegate again with work that rule allows, or do that part yourself once you can.`;

  if (ended) return `The subagent ended its turn on ${ended.tool} without writing an answer.`;

  return 'The subagent ended its turn without writing an answer.';
};

/**
 * What the primary reads of a subagent's assignment: its answer, or, when it wrote none, what ended
 * its turn and the last thing it said before that.
 */
export const answerText = async (
  tx: Tx,
  child: ConversationId,
  settled: SettledSubmissionRecord,
) => {
  const answer =
    settled.status === 'done' && settled.type === 'input'
      ? saidIn(await tx.entry(AssistantEntry, settled.answer))
      : '';

  if (answer) return { answered: true, text: answer };

  const turn = settled.entry ? await readTurn(tx, child, settled.entry) : undefined;

  const ending =
    settled.status === 'unanswered'
      ? unansweredText(settled.reason, settled.detail)
      : endedText(turn?.ended);

  return {
    answered: false,
    text: turn?.said ? `${ending}\n\nThe last it said:\n\n${turn.said}` : ending,
  };
};

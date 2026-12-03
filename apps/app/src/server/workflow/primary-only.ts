import type { Context } from '@earendil-works/chord/context';
import type { ConversationId, DocumentReader } from '@earendil-works/pi-durable';
import type { ToolName } from '@visor/shared/tools/tool-catalog';

import { readOwner } from './documents';

/**
 * Tools that act for the item or need the owner's attention, which only a primary conversation has.
 * A subagent is made without them. Each still refuses a subagent's call, as one made before they
 * were left out still has them, and says what to do instead.
 */
export const PRIMARY_ONLY = {
  stage_report: 'Only the primary reports the stage. End your turn with your findings as text.',
  return_to_stage:
    'Only the primary goes back to an earlier stage. End your turn and say in your answer which stage the work should go back to, and why.',
  choose_project:
    "Only the primary chooses the ticket's project. End your turn and say in your answer which repository the work belongs in.",
  propose_split:
    'Only the primary splits the work. End your turn and say in your answer how it comes apart.',
  propose_council:
    'Only the primary proposes a council. End your turn and say in your answer which council the owner asked for.',
  start_council:
    'Only the primary starts a council. End your turn and say in your answer which council the owner asked for.',
  council_status:
    'Only the primary follows its councils. End your turn and say in your answer what you need to know about the council.',
  stop_council:
    'Only the primary stops its councils. End your turn and say in your answer what the owner wants stopped.',
  message_run:
    'Only the primary talks to its runs. End your turn and say in your answer what the run should hear.',
  move_run:
    'Only the primary moves its runs. End your turn and say in your answer where the owner wants it to go.',
  carry_on_run:
    'Only the primary carries its runs on. End your turn and say in your answer which run should go on, and to which stage.',
  stop_run:
    'Only the primary stops its runs. End your turn and say in your answer which run to stop.',
  choose_workflow:
    'Only the primary chooses the workflow. End your turn and say in your answer which workflow the owner asked for.',
  prepare_workspace:
    'Only the primary prepares the workspace. End your turn and say in your answer that the work needs a prepared worktree or services.',
  ask_question:
    'Only the primary asks the owner. End your turn with the question and its choices in your answer.',
  start_chat:
    'Only the primary starts chats. End your turn and say in your answer what the chat should do.',
  tidy_up: 'Only the main conversation tidies its panels.',
} as const satisfies Partial<Record<ToolName, string>>;

export const refuseSubagent = async (
  read: DocumentReader,
  id: ConversationId,
  tool: keyof typeof PRIMARY_ONLY,
  context: Context,
) => {
  if ((await readOwner(read, id, context)) !== id) throw new Error(PRIMARY_ONLY[tool]);
};

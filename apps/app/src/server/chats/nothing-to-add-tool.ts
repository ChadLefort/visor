import { AgentDoc, type ConversationId, defineTool, type Tx } from '@earendil-works/pi-durable';
import { obj } from '@earendil-works/pi-schema';
import { TOOL_NAMES, toolRegistration } from '@visor/shared/tool-catalog';

import { readOwner } from '@/server/workflow/documents';

/**
 * Ends a turn a report from another instance woke, when the agent has nothing to add to what the
 * owner already reads. The call draws nothing and no model request follows it.
 */
export const nothingToAddTool = defineTool({
  ...toolRegistration('nothing_to_add'),
  description:
    "End your turn without a reply. Use it only when a report from a chat on another instance woke you and you have nothing to add to it: the owner already reads the report as that instance's own message. Call it on its own, with no text before it.",
  parameters: obj({}),
  replay: 'safe',
  execute: async (_args, api, context) => {
    // A subagent's turn ends in its report, which its primary is waiting on.
    if ((await readOwner(api, api.conversationId, context)) !== api.conversationId)
      throw new Error(
        'Only the main conversation ends a turn this way. End yours with your report.',
      );

    return {
      output: [{ type: 'text', text: 'Nothing shown. Stop here.' }],
      control: { terminate: true },
    };
  },
});

/**
 * Offers `nothing_to_add` from the conversation's next request on, as `tool_search` loads a tool:
 * once a conversation hands work to another instance, reports can wake it. It stays offered for
 * the rest of the conversation, so the provider's cached prompt changes once.
 */
export const offerNothingToAdd = async (tx: Tx, conversationId: ConversationId) => {
  const agent = await tx.doc(AgentDoc, conversationId);
  const name = TOOL_NAMES.nothing_to_add;
  const { modelTools } = agent;

  if (Array.isArray(modelTools)) {
    if (!modelTools.includes(name)) modelTools.push(name);

    return;
  }

  if (modelTools?.add?.includes(name)) return;

  agent.modelTools = {
    ...(modelTools?.remove ? { remove: [...modelTools.remove] } : {}),
    add: [...(modelTools?.add ?? []), name],
  };
};

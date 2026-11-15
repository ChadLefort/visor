import { defineTool } from '@earendil-works/pi-durable';
import { obj } from '@earendil-works/pi-schema';
import { toolRegistration } from '@visor/shared/tool-catalog';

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

import type { Context } from '@earendil-works/chord/context';
import type { Conversation, Harness } from '@earendil-works/pi-durable';
import { WorkflowControlError } from '@visor/shared/responses';
import type { AgentTranscript } from '@visor/shared/stage-agents';

import { readTranscript } from '~/server/runtime/snapshot/snapshot';

import { AgentsDoc, agentStatus, agentWorking } from './documents';

// Lets the owner read a subagent's conversation and steer it while it works.
export const createSubagents = (options: {
  harness: Harness;
  conversationFor: (key: string) => Promise<Conversation>;
  context: Context;
}) => {
  const { context } = options;

  const find = async (key: string, id: string) => {
    const owner = await options.conversationFor(key);
    const agent = (await options.harness.snapshot(AgentsDoc, owner.id, context))?.agents[id];

    if (!agent)
      throw new WorkflowControlError(
        'invalid-request',
        'That subagent is not part of this ticket.',
      );

    return agent;
  };

  const transcript = async (key: string, id: string): Promise<AgentTranscript> => {
    const { conversationId, call: _call, ...agent } = await find(key, id);

    // The status the item's snapshot shows, so a stopped subagent's sheet offers no composer.
    return options.harness.commit(
      async (tx) => ({
        agent: { ...agent, status: await agentStatus(tx, agent) },
        ...(await readTranscript(tx, conversationId)),
      }),
      context,
    );
  };

  const steer = async (key: string, id: string, content: string, requestId: string) => {
    const agent = await find(key, id);

    // A record left `running` by Stop would start a run that nothing tracks, so its task decides.
    if (!(await options.harness.commit((tx) => agentWorking(tx, agent), context)))
      throw new WorkflowControlError(
        'stale',
        'This subagent has finished or was stopped. Message the primary agent instead.',
      );

    const conversation = await options.harness.conversation(agent.conversationId, context);

    if (!conversation) throw new Error('The subagent conversation is missing.');

    await conversation.submit({ type: 'input', content, requestId, whenBusy: 'steer' }, context);
  };

  return { agentTranscript: transcript, steerAgent: steer };
};

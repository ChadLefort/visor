import type { Context } from '@earendil-works/chord/context';
import type { Conversation, Harness } from '@earendil-works/pi-durable';
import type { AgentTranscript } from '@visor/shared/agents/stage-agents';
import { WorkflowControlError } from '@visor/shared/responses';
import type { SettingsValues } from '@visor/shared/settings/settings';
import { workflowLookup } from '@visor/shared/workflow/workflow-config';

import { readTranscript } from '~/server/runtime/snapshot/snapshot';

import { AgentsDoc, publicAgent } from './documents';
import { followUpSubagent } from './follow-up';

const missing = () =>
  new WorkflowControlError('invalid-request', 'That subagent is not part of this ticket.');

export const createSubagents = (options: {
  harness: Harness;
  conversationFor: (key: string) => Promise<Conversation>;
  readSettings: () => Promise<Pick<SettingsValues, 'workflow' | 'workflows'>>;
  context: Context;
}) => {
  const { context } = options;

  const find = async (key: string, id: string) => {
    const owner = await options.conversationFor(key);
    const agent = (await options.harness.snapshot(AgentsDoc, owner.id, context))?.agents[id];

    if (!agent) throw missing();

    return agent;
  };

  const transcript = async (key: string, id: string): Promise<AgentTranscript> => {
    const stored = await find(key, id);

    return options.harness.commit(async (tx) => {
      const { earlier, messages, ...rest } = await readTranscript(tx, stored.conversationId);

      return {
        agent: await publicAgent(tx, stored),
        ...rest,
        messages: earlier ? messages : messages.slice(1),
      };
    }, context);
  };

  const steer = async (key: string, id: string, content: string, requestId: string) => {
    const owner = await options.conversationFor(key);
    const workflowOf = workflowLookup(await options.readSettings());

    await followUpSubagent(
      {
        conversation: (conversationId, callContext) =>
          options.harness.conversation(conversationId, callContext),
        commit: (change, callContext) => owner.commit(change, callContext),
      },
      {
        owner: owner.id,
        id,
        content,
        call: `owner:${requestId}`,
        steerRequestId: requestId,
        background: true,
        workflowOf,
        onMissing: missing,
        onCouncil: (running) =>
          running
            ? undefined
            : new WorkflowControlError(
                'stale',
                'This council member has finished or was stopped. Message the primary agent instead.',
              ),
      },
      context,
    );
  };

  return { agentTranscript: transcript, steerAgent: steer };
};

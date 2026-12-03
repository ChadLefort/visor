import { defineTool } from '@earendil-works/pi-durable';
import { obj, opt, str } from '@earendil-works/pi-schema';
import { BRANCH_NAME } from '@visor/shared/github/github';
import { toolRegistration } from '@visor/shared/tools/tool-catalog';

import { withSplitNote } from '~/server/orchestration/stages';

import { requireItem, WorkspaceDoc } from './documents';
import type { Engine } from './engine';
import { itemWorkflow } from './item-workflow';
import { refuseSubagent } from './primary-only';
import { backgroundAgentsWorking } from './subagents/documents';
import { stageId, stageWait } from './tools';
import { returnStageRefusal, returnToStage } from './transitions';
import type { ReadWorkflows, StageMove } from './transitions';

export const createReturnToStageTool = (readWorkflows: ReadWorkflows, engine: () => Engine) =>
  defineTool({
    ...toolRegistration('return_to_stage'),
    description:
      'Go back to an earlier stage, by its id, and run the stages after it again. Each stage goes back only to the earlier stages the workflow allows from it; a refusal names them. Use it when later work shows the change falls short, like a missed acceptance criterion or a review or CI finding that needs real rework, rather than patching it in a later stage. To start the next part of a ticket split into stacked pull requests, go back with nextBranch to the earliest stage this one can go back to, once this part is published, even after the ticket has completed.',
    parameters: obj({
      stage: stageId,
      reason: str({ minLength: 1, maxLength: 4000 }),
      nextBranch: opt(str({ pattern: BRANCH_NAME.source })),
    }),
    // Going back twice to the same stage would record the step twice; a rerun is refused instead.
    replay: 'unsafe',
    execute: async (args, api, context) => {
      await refuseSubagent(api, api.conversationId, 'return_to_stage', context);

      const workflowOf = await readWorkflows();

      const { reply, ends, began } = await api.commit(async (tx): Promise<StageMove> => {
        const item = await requireItem(tx, api.conversationId);
        const workflow = itemWorkflow(workflowOf, item);
        const refused = returnStageRefusal(item, args, workflow);

        if (refused) throw new Error(refused);

        const waits = await stageWait(tx, api.conversationId, item, workflow, 'back');

        if (waits) return { reply: waits, ends: false };

        const working = await backgroundAgentsWorking(tx, api.conversationId);

        if (working.length) {
          return {
            reply: `Not yet: ${working.join(', ')} ${working.length === 1 ? 'is' : 'are'} still working in the background. End your turn to wait for each report first.`,
            ends: false,
          };
        }

        // The worktree record too, or preparing the workspace again would restore the old branch.
        if (args.nextBranch) {
          (await tx.doc(WorkspaceDoc, api.conversationId)).branch = args.nextBranch;
        }

        return withSplitNote(
          tx,
          api.conversationId,
          item,
          workflow,
          returnToStage(item, args, workflow),
        );
      }, context);

      const text = began ? await engine().beginStage(api.conversationId, began, reply) : reply;

      return {
        output: [{ type: 'text' as const, text }],
        ...(ends ? { control: { terminate: true as const } } : {}),
      };
    },
  });

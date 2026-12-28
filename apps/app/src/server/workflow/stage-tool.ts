import type { Context } from '@earendil-works/chord/context';
import { StringEnum } from '@earendil-works/pi-ai';
import { defineTool } from '@earendil-works/pi-durable';
import type { ToolExecutionApi } from '@earendil-works/pi-durable';
import { arr, bool, obj, opt, str } from '@earendil-works/pi-schema';
import { BRANCH_NAME } from '@visor/shared/github/github';
import { toolRegistration } from '@visor/shared/tools/tool-catalog';
import { STAGE_LIMIT } from '@visor/shared/workflow/workflow-config';

import { withSplitNote } from '~/server/orchestration/stages';
import { refuseExtraFields } from '~/server/tools/action-fields';

import { openTodosReminder } from './checklist';
import { requireItem, WorkspaceDoc } from './documents';
import type { Engine } from './engine';
import { itemWorkflow } from './item-workflow';
import { refuseSubagent } from './primary-only';
import { stageOutcome } from './stage-outcome';
import { backgroundAgentsWorking } from './subagents/documents';
import { stageId, stageWait } from './tools';
import { recordStageReport, returnStageRefusal, returnToStage } from './transitions';
import type { ReadWorkflows, StageMove } from './transitions';

const DESCRIPTION = `Finish the current stage, or go back to an earlier one.
- finish always takes \`stage\`, the current one, \`summary\`, what it did, and \`outcome\`: "completed" when its work is done, or "blocked" with the \`blockers\` you need the owner to resolve. When the first stage finishes, list in skipStages the ids of stages its instructions say the work may leave out and that it doesn't need. Set noChangeNeeded at any stage, before a pull request is linked, when the ticket turns out to need no code change, with the why in \`summary\`: the work completes and the later stages show as not needed. Set split only when its instructions offer it.
- return: \`stage\` is the earlier stage to run again, with the stages after it, and \`reason\` says why. Each stage goes back only to the earlier stages the workflow allows from it; a refusal names them. Use it when later work shows the change falls short, like a missed acceptance criterion or a review or CI finding that needs real rework, rather than patching it in a later stage. To start the next part of a ticket split into stacked pull requests, go back with nextBranch to the earliest stage this one can go back to, once this part is published, even after the ticket has completed.`;

const text = (maxLength: number) => str({ minLength: 1, maxLength });

type StageArgs = {
  action: 'finish' | 'return';
  stage: string;
  outcome?: 'completed' | 'blocked';
  summary?: string;
  blockers?: string[];
  skipStages?: string[];
  noChangeNeeded?: boolean;
  split?: boolean;
  reason?: string;
  nextBranch?: string;
};

const FIELDS: Record<StageArgs['action'], ReadonlySet<string>> = {
  finish: new Set([
    'stage',
    'outcome',
    'summary',
    'blockers',
    'skipStages',
    'noChangeNeeded',
    'split',
  ]),
  return: new Set(['stage', 'reason', 'nextBranch']),
};

type Moving = {
  args: StageArgs;
  api: ToolExecutionApi;
  context: Context;
  readWorkflows: ReadWorkflows;
};

const busy = (working: string[], then: string) =>
  `${working.join(', ')} ${working.length === 1 ? 'is' : 'are'} still working in the background. ${then}`;

const finish = ({ args, api, context, readWorkflows }: Moving) => {
  const { summary } = args;
  const outcome = stageOutcome(args);

  if (!summary) throw new Error('A finish needs `summary`.');

  const report = { ...args, outcome, summary };

  return readWorkflows().then((workflowOf) =>
    api.commit(async (tx): Promise<StageMove> => {
      const item = await requireItem(tx, api.conversationId);
      const workflow = itemWorkflow(workflowOf, item);

      const waits = await stageWait(tx, api.conversationId, item, workflow, 'report');

      if (waits) return { reply: waits, ends: false };

      const working = await backgroundAgentsWorking(tx, api.conversationId);

      if (working.length) {
        return {
          reply: `Not recorded yet: ${busy(working, 'End your turn to wait; each report arrives as a message. Then finish the stage.')}`,
          ends: false,
        };
      }

      const reminder =
        outcome === 'completed' ? await openTodosReminder(tx, api.conversationId, item) : undefined;

      if (reminder) return { reply: reminder, ends: false };

      return withSplitNote(
        tx,
        api.conversationId,
        item,
        workflow,
        recordStageReport(item, report, workflow),
      );
    }, context),
  );
};

const goBack = ({ args, api, context, readWorkflows }: Moving) => {
  const { stage, reason, nextBranch } = args;

  if (!reason) throw new Error('A return needs `reason`.');

  const back = { stage, reason, ...(nextBranch ? { nextBranch } : {}) };

  return readWorkflows().then((workflowOf) =>
    api.commit(async (tx): Promise<StageMove> => {
      const item = await requireItem(tx, api.conversationId);
      const workflow = itemWorkflow(workflowOf, item);
      const refused = returnStageRefusal(item, back, workflow);

      if (refused) throw new Error(refused);

      const waits = await stageWait(tx, api.conversationId, item, workflow, 'back');

      if (waits) return { reply: waits, ends: false };

      const working = await backgroundAgentsWorking(tx, api.conversationId);

      if (working.length) {
        return {
          reply: `Not yet: ${busy(working, 'End your turn to wait for each report first.')}`,
          ends: false,
        };
      }

      // oxlint-disable-next-line visor/comments
      // The worktree record too, or preparing the workspace again would restore the old branch.
      if (nextBranch) (await tx.doc(WorkspaceDoc, api.conversationId)).branch = nextBranch;

      return withSplitNote(
        tx,
        api.conversationId,
        item,
        workflow,
        returnToStage(item, back, workflow),
      );
    }, context),
  );
};

export const createStageTool = (readWorkflows: ReadWorkflows, engine: () => Engine) =>
  defineTool({
    ...toolRegistration('stage'),
    description: DESCRIPTION,
    parameters: obj({
      action: StringEnum(['finish', 'return'] as const),
      stage: stageId,
      outcome: opt(StringEnum(['completed', 'blocked'] as const)),
      summary: opt(text(6000)),
      blockers: opt(arr(text(2000), { maxItems: 20 })),
      skipStages: opt(arr(stageId, { maxItems: STAGE_LIMIT })),
      noChangeNeeded: opt(bool()),
      split: opt(bool()),
      reason: opt(text(4000)),
      nextBranch: opt(str({ pattern: BRANCH_NAME.source })),
    }),
    callers: ['model'],
    // oxlint-disable-next-line visor/comments
    // A rerun after the move committed is refused by the state it left: the stage it finished is no
    // longer current, and a stage can't go back to itself.
    replay: 'safe',
    execute: async (args, api, context) => {
      await refuseSubagent(api, api.conversationId, 'stage', context);
      refuseExtraFields(args.action, args, FIELDS);

      const moving = { args, api, context, readWorkflows };

      const { reply, ends, began } = await (args.action === 'finish'
        ? finish(moving)
        : goBack(moving));

      const text = began ? await engine().beginStage(api.conversationId, began, reply) : reply;

      return {
        output: [{ type: 'text' as const, text }],
        ...(ends ? { control: { terminate: true as const } } : {}),
      };
    },
  });

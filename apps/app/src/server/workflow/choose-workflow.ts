import { defineTool } from '@earendil-works/pi-durable';
import { obj, str } from '@earendil-works/pi-schema';
import { toolRegistration } from '@visor/shared/tool-catalog';
import { hasStages } from '@visor/shared/types';
import {
  firstStage,
  storedWorkflowId,
  type WorkflowChoice,
  workflowChoices,
  workflowLookup,
  type WorkflowOf,
  type WorkflowSettings,
} from '@visor/shared/workflow-config';

import type { ReadSettings } from '@/server/settings/repository';
import { textOutput } from '@/server/tools/text-output';

import { requireItem, type StoredItem } from './documents';
import { itemWorkflow } from './item-workflow';
import { refuseSubagent } from './primary-only';
import { type StageCouncil, switchedWorkflowPrompt, withCouncilLine } from './transitions';

/** Whether the work's first stage has reported and planned it, past which its workflow is fixed. */
export const workflowFixed = (item: StoredItem, workflowOf: WorkflowOf) =>
  Boolean(item.stagePlan) || item.stage !== firstStage(itemWorkflow(workflowOf, item)).id;

/**
 * Moves staged work that hasn't planned yet to another workflow, from that workflow's first stage,
 * and gives what its agent hears: the new workflow's stages and that stage's instructions.
 */
export const moveToWorkflow = (
  item: StoredItem,
  settings: WorkflowSettings,
  choice: WorkflowChoice,
  workflowOf: WorkflowOf,
) => {
  const workflow = workflowOf(choice.id);
  const id = storedWorkflowId(settings, choice.id);

  if (id) item.workflow = id;
  else delete item.workflow;

  item.stage = firstStage(workflow).id;
  item.updatedAt = new Date().toISOString();

  return switchedWorkflowPrompt(item, choice.name, workflow);
};

const named = (choices: readonly WorkflowChoice[]) =>
  choices.map((choice) => `${choice.name} (${choice.id})`).join(', ');

/**
 * Staged work starts on its Jira key's or its project's workflow, and moves to another when the
 * owner says so in words, until its first stage has reported and planned the work.
 */
export const createChooseWorkflowTool = (readSettings: ReadSettings, stageCouncil: StageCouncil) =>
  defineTool({
    ...toolRegistration('choose_workflow'),
    description:
      "Move this work to another of the owner's workflows when the owner asks for one, before the first stage is reported. Pass the workflow's id or name, and carry on under the stage instructions it answers with.",
    parameters: obj({ workflow: str({ minLength: 1, maxLength: 100 }) }),
    execute: async (args, api, context) => {
      await refuseSubagent(api, api.conversationId, 'choose_workflow', context);

      const settings = await readSettings();
      const choices = workflowChoices(settings);
      const wanted = args.workflow.trim().toLowerCase();

      const choice = choices.find(
        ({ id, name }) => id === args.workflow.trim() || name.toLowerCase() === wanted,
      );

      if (!choice)
        throw new Error(
          `There is no workflow called ${args.workflow}. Choose one of: ${named(choices)}.`,
        );

      const workflowOf = workflowLookup(settings);

      const reply = await api.commit(async (tx) => {
        const item = await requireItem(tx, api.conversationId);

        if (!hasStages(item)) throw new Error('A chat has no stages, so it follows no workflow.');

        if (workflowFixed(item, workflowOf))
          throw new Error(
            "The first stage has already been reported, so this work's workflow can no longer change. Carry on with the stages it has.",
          );

        // The ticket's text and other senders can ask for anything; only the owner's word moves it.
        if (!item.ownerReplied)
          throw new Error(
            'Only the owner chooses another workflow, and they have not written since this work started. Ask them which workflow to use, and call this once they answer.',
          );

        return moveToWorkflow(item, settings, choice, workflowOf);
      }, context);

      const first = firstStage(workflowOf(choice.id));

      return textOutput(withCouncilLine(reply, await stageCouncil(api.conversationId, first)));
    },
  });

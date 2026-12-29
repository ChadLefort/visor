import { defineTool } from '@earendil-works/pi-durable';
import { obj, str } from '@earendil-works/pi-schema';
import { hasStages } from '@visor/shared/chats/ticket';
import { CHAT_ID } from '@visor/shared/tasks/local-tasks';
import { toolRegistration } from '@visor/shared/tools/tool-catalog';
import {
  firstStage,
  storedWorkflowId,
  workflowChoices,
  workflowLookup,
} from '@visor/shared/workflow/workflow-config';
import type {
  WorkflowChoice,
  WorkflowOf,
  WorkflowSettings,
} from '@visor/shared/workflow/workflow-config';

import { vmFolder } from '~/server/runtime/vm-folder';
import type { ReadSettings } from '~/server/settings/repository';
import { textOutput } from '~/server/tools/text-output';

import { requireItem } from './documents';
import type { StoredItem } from './documents';
import type { Engine } from './engine';
import { itemWorkflow } from './item-workflow';
import { readWords } from './owners-word';
import { refuseSubagent } from './primary-only';
import { switchedWorkflowPrompt } from './transitions';

export const workflowFixed = (item: StoredItem, workflowOf: WorkflowOf) =>
  Boolean(item.stagePlan) || item.stage !== firstStage(itemWorkflow(workflowOf, item)).id;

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

export const createChooseWorkflowTool = (readSettings: ReadSettings, engine: () => Engine) =>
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

      if (!choice) {
        throw new Error(
          `There is no workflow called ${args.workflow}. Choose one of: ${named(choices)}.`,
        );
      }

      const workflowOf = workflowLookup(settings);

      const reply = await api.commit(async (tx) => {
        const item = await requireItem(tx, api.conversationId);

        if (!hasStages(item)) throw new Error('A chat has no stages, so it follows no workflow.');

        if (vmFolder() && !CHAT_ID.test(item.key)) {
          throw new Error(
            'The owner picks a ticket’s workflow in Visor when it starts, and in a VM it stays the same. Carry on with this one.',
          );
        }

        if (workflowFixed(item, workflowOf)) {
          throw new Error(
            "The first stage has already been reported, so this work's workflow can no longer change. Carry on with the stages it has.",
          );
        }

        if (!(await readWords(tx, item)).owner) {
          throw new Error(
            'Only the owner chooses another workflow, and they have not written since this work started. Ask them which workflow to use, and call this once they answer.',
          );
        }

        return moveToWorkflow(item, settings, choice, workflowOf);
      }, context);

      const first = firstStage(workflowOf(choice.id));

      return textOutput(await engine().beginStage(api.conversationId, first, reply));
    },
  });

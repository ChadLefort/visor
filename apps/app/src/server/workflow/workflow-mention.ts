import type { Context } from '@earendil-works/chord/context';
import type { Harness } from '@earendil-works/pi-durable';
import { messageIntent } from '@visor/shared/mentions';
import type { SendNote } from '@visor/shared/send-notes';
import { hasStages, isChat } from '@visor/shared/types';
import {
  enabledStages,
  storedWorkflowId,
  type WorkflowChoice,
  workflowChoices,
  type WorkflowConfig,
  workflowLookup,
  type WorkflowSettings,
} from '@visor/shared/workflow-config';

import type { ReadSettings } from '@/server/settings/repository';

import { moveToWorkflow, workflowFixed } from './choose-workflow';
import { ItemDoc, requireItem, type StoredItem } from './documents';
import type { Engine } from './engine';

type WorkflowNote = Pick<SendNote, 'workflow' | 'asides'>;

/** The workflow a message names as `@workflow:<id>`, from the owner's workflows. */
const mentionedWorkflow = (text: string, settings: WorkflowSettings) =>
  messageIntent(text, { instances: [], models: [], workflows: workflowChoices(settings) }).workflow;

// A chat with no project to change can only take stages that change no files.
const changesNoFiles = (workflow: WorkflowConfig) =>
  enabledStages(workflow).every((stage) => stage.readOnly);

const noted = (choice: WorkflowChoice, outcome: NonNullable<SendNote['workflow']>['outcome']) => ({
  workflow: { id: choice.id, name: choice.name, outcome },
});

/**
 * What a workflow named in a new chat's first message does, decided before the chat exists: a
 * chat in a repository takes its stages, and one without takes only stages that change no files.
 */
export const newChatWorkflow = (
  text: string,
  settings: WorkflowSettings,
  repository: string | undefined,
) => {
  const choice = mentionedWorkflow(text, settings);

  if (!choice) return undefined;

  const takes = Boolean(repository) || changesNoFiles(workflowLookup(settings)(choice.id));

  return { choice, ...noted(choice, takes ? 'started' : 'needs-project') };
};

/** Gives a chat the workflow's stages from its first one, as starting its Board card does. */
export const startWorkflowStages = (
  engine: Engine,
  settings: WorkflowSettings,
  item: Pick<StoredItem, 'key' | 'summary' | 'description' | 'sourceRepo'>,
  choice: WorkflowChoice,
) => {
  const workflow = storedWorkflowId(settings, choice.id);

  return engine.startStages(item.key, {
    summary: item.summary,
    description: item.description,
    ...(item.sourceRepo ? { repository: item.sourceRepo } : {}),
    ...(workflow ? { workflow } : {}),
    workflowChoices: workflowChoices(settings),
  });
};

type MentionDependencies = {
  engine: Engine;
  harness: Harness;
  readSettings: ReadSettings;
  context: Context;
};

// Staged work moves to the workflow until its first stage reports; after that it keeps its own.
const moveStaged = async (
  { engine, readSettings, context }: MentionDependencies,
  key: string,
  choice: WorkflowChoice,
): Promise<WorkflowNote> => {
  const settings = await readSettings();
  const workflowOf = workflowLookup(settings);
  const conversation = await engine.conversationFor(key);

  const moved = await conversation.commit(async (tx) => {
    const item = await requireItem(tx, conversation.id);

    return workflowFixed(item, workflowOf)
      ? undefined
      : moveToWorkflow(item, settings, choice, workflowOf);
  }, context);

  return moved ? { ...noted(choice, 'switched'), asides: [moved] } : noted(choice, 'kept');
};

/**
 * Acts on the workflow a message names as the owner sends it. Staged work that hasn't planned
 * moves to it, as `choose_workflow` moves it; work past its first stage keeps its own. A chat takes
 * on its stages, or says it needs a project first. Gives what the message's note says about it.
 */
export const applyWorkflowMention = async (
  dependencies: MentionDependencies,
  key: string,
  text: string,
): Promise<WorkflowNote> => {
  const settings = await dependencies.readSettings();
  const choice = mentionedWorkflow(text, settings);

  if (!choice) return {};

  const conversation = await dependencies.engine.conversationFor(key);

  const item = (await dependencies.harness.snapshot(ItemDoc, conversation.id, dependencies.context))
    ?.item;

  if (!item) return {};

  if (hasStages(item)) return moveStaged(dependencies, key, choice);

  if (!isChat(item)) return {};

  const usable = item.sourceRepo && !item.plainFolder;

  if (!usable && !changesNoFiles(workflowLookup(settings)(choice.id)))
    return noted(choice, 'needs-project');

  await startWorkflowStages(dependencies.engine, settings, item, choice);

  return noted(choice, 'started');
};

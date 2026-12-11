import type { Context } from '@earendil-works/chord/context';
import type { Harness } from '@earendil-works/pi-durable';
import { hasStages, isChat } from '@visor/shared/chats/ticket';
import { messageIntent } from '@visor/shared/composer/mentions';
import type { SendNote } from '@visor/shared/composer/send-notes';
import {
  enabledStages,
  storedWorkflowId,
  workflowChoices,
  workflowLookup,
} from '@visor/shared/workflow/workflow-config';
import type {
  WorkflowChoice,
  WorkflowConfig,
  WorkflowSettings,
} from '@visor/shared/workflow/workflow-config';

import type { ReadSettings } from '~/server/settings/repository';

import { moveToWorkflow, workflowFixed } from './choose-workflow';
import { ItemDoc, requireItem } from './documents';
import type { StoredItem } from './documents';
import type { Engine } from './engine';

type WorkflowNote = Pick<SendNote, 'workflow' | 'asides'>;

const mentionedWorkflow = (text: string, settings: WorkflowSettings) =>
  messageIntent(text, { instances: [], models: [], workflows: workflowChoices(settings) }).workflow;

const changesNoFiles = (workflow: WorkflowConfig) =>
  enabledStages(workflow).every((stage) => stage.readOnly);

const noted = (choice: WorkflowChoice, outcome: NonNullable<SendNote['workflow']>['outcome']) => ({
  workflow: { id: choice.id, name: choice.name, outcome },
});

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

export const applyWorkflowMention = async (
  dependencies: MentionDependencies,
  key: string,
  text: string,
): Promise<WorkflowNote> => {
  if (!text.includes('@')) return {};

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

  if (!usable && !changesNoFiles(workflowLookup(settings)(choice.id))) {
    return noted(choice, 'needs-project');
  }

  await startWorkflowStages(dependencies.engine, settings, item, choice);

  return noted(choice, 'started');
};

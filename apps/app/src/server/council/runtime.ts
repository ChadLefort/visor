import { join } from 'node:path';

import type { ConversationId } from '@earendil-works/pi-durable';
import type { ApplyCouncil, EditCouncil } from '@visor/shared/agents/council';
import type { WorkflowStage } from '@visor/shared/workflow/workflow-config';

import { profilePaths } from '~/server/database/profile-paths';
import type { ApplicationModelState } from '~/server/models/application-models';
import type { FeatureContext } from '~/server/runtime/feature-context';
import { piAgentDir } from '~/server/runtime/home';
import type { ReadSettings } from '~/server/settings/repository';
import type { DefinitionScope } from '~/server/workflow/definition-catalog';
import type { Engine } from '~/server/workflow/engine';

import { applyCouncil } from './decide';
import { applyCouncilMention, newChatCouncil } from './mention';
import {
  dismissCouncil,
  editCouncil,
  listAllCouncils,
  listCouncils,
  listProjectCouncils,
  startCouncil,
  stopCouncil,
} from './proposal';
import type { CouncilDependencies } from './sources';
import { beginStageCouncil, beginWorktreeCouncil } from './stage';
import { createCouncilTasks } from './task';
import { createCouncilTool } from './tool';

type CouncilOptions = {
  late: FeatureContext & { engine: () => Engine };
  readSettings: ReadSettings;
  modelState: ApplicationModelState;
  database: string;
  inVm: boolean;
  vms: CouncilDependencies['vms'];
  install?: CouncilDependencies['install'];
};

export const createCouncils = ({
  late,
  readSettings,
  modelState,
  database,
  inVm,
  vms,
  install,
}: CouncilOptions) => {
  const profile = profilePaths(database);

  const dependencies: CouncilDependencies = {
    ...late,
    readSettings,
    folders: { piPrompts: join(piAgentDir(), 'prompts'), profileCouncils: profile.councils },
    profileAgents: profile.agents,
    patches: join(profile.root, 'council'),
    pushPasses: profile.pushPasses,
    inVm,
    vms,
    install,
    models: async () => {
      await modelState.initialize();

      return modelState.models;
    },
  };

  const { coordinator, tasks } = createCouncilTasks(dependencies);

  const start = (key: string, input: EditCouncil) =>
    startCouncil(dependencies, coordinator, key, input);

  const apply = (key: string, run: string, pick: ApplyCouncil) =>
    applyCouncil(dependencies, coordinator, key, run, pick);

  const inWords = {
    start: (key: string, input: EditCouncil) =>
      startCouncil(dependencies, coordinator, key, input, true),
    apply: (key: string, run: string, pick: ApplyCouncil) =>
      applyCouncil(dependencies, coordinator, key, run, pick, true),
  };

  return {
    tasks,
    folders: dependencies.folders,
    tools: [createCouncilTool(dependencies, inWords)],
    stageCouncil: (conversation: ConversationId, stage: WorkflowStage | undefined) =>
      beginStageCouncil(dependencies, start, conversation, stage),
    worktreeCouncil: (conversation: ConversationId) =>
      beginWorktreeCouncil(dependencies, start, conversation),
    actions: {
      list: (key: string) => listCouncils(dependencies, key),
      listFor: (project?: string) => listProjectCouncils(dependencies, project),
      listAll: () => listAllCouncils(dependencies),
      edit: (key: string, input: EditCouncil) => editCouncil(dependencies, key, input),
      start,
      dismiss: (key: string, id: string) => dismissCouncil(dependencies, key, id),
      stop: (key: string, run: string) => stopCouncil(dependencies, key, run),
      apply,
      mention: (key: string, text: string) => applyCouncilMention(dependencies, key, text),
      newChat: (text: string, scope: DefinitionScope) => newChatCouncil(dependencies, text, scope),
    },
  };
};

export type Councils = ReturnType<typeof createCouncils>;

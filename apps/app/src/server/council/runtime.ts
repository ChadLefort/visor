import { join } from 'node:path';

import { getAgentDir } from '@earendil-works/pi-coding-agent';
import type { ConversationId } from '@earendil-works/pi-durable';
import type { ApplyCouncil, EditCouncil } from '@visor/shared/council';
import type { WorkflowStage } from '@visor/shared/workflow-config';

import { profilePaths } from '~/server/database/profile-paths';
import type { ApplicationModelState } from '~/server/models/application-models';
import type { FeatureContext } from '~/server/runtime/feature-context';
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
import { beginStageCouncil } from './stage';
import { createCouncilTasks } from './task';
import { createProposeCouncilTool } from './tool';

type CouncilOptions = {
  late: FeatureContext & { engine: () => Engine };
  readSettings: ReadSettings;
  modelState: ApplicationModelState;
  /** The profile's database, beside which its `agents` and `councils` folders are. */
  database: string;
  install?: CouncilDependencies['install'];
};

/**
 * Councils: several workers take the same request on their own, then reviewers weigh what they
 * returned. The tasks that run them, the tool that proposes one, and the owner's hand on the card.
 */
export const createCouncils = ({
  late,
  readSettings,
  modelState,
  database,
  install,
}: CouncilOptions) => {
  const profile = profilePaths(database);

  const dependencies: CouncilDependencies = {
    ...late,
    readSettings,
    // Pi's own prompts, from the folder Pi reads them from.
    folders: { piPrompts: join(getAgentDir(), 'prompts'), profileCouncils: profile.councils },
    profileAgents: profile.agents,
    patches: join(profile.root, 'council'),
    pushPasses: profile.pushPasses,
    install,
    models: async () => {
      await modelState.initialize();

      return modelState.models;
    },
  };

  const { coordinator, tasks } = createCouncilTasks(dependencies);

  const start = (key: string, input: EditCouncil) =>
    startCouncil(dependencies, coordinator, key, input);

  return {
    tasks,
    /** Where the owner's global councils are, which Settings edits. */
    folders: dependencies.folders,
    tools: [createProposeCouncilTool(dependencies)],
    /** Puts up the card of the council a stage names as work reaches it; see `StageCouncil`. */
    stageCouncil: (conversation: ConversationId, stage: WorkflowStage | undefined) =>
      beginStageCouncil(dependencies, start, conversation, stage),
    actions: {
      list: (key: string) => listCouncils(dependencies, key),
      /** For a chat not started yet: the global councils, and the project's when given. */
      listFor: (project?: string) => listProjectCouncils(dependencies, project),
      /** Every project's councils, for a workflow stage to name. */
      listAll: () => listAllCouncils(dependencies),
      edit: (key: string, input: EditCouncil) => editCouncil(dependencies, key, input),
      start,
      dismiss: (key: string, id: string) => dismissCouncil(dependencies, key, id),
      stop: (key: string, run: string) => stopCouncil(dependencies, key, run),
      /** Lands the owner's pick on a council that made changes. */
      apply: (key: string, run: string, pick: ApplyCouncil) =>
        applyCouncil(dependencies, coordinator, key, run, pick),
      /** Acts on a council the owner's message names, and gives what its note says about it. */
      mention: (key: string, text: string) => applyCouncilMention(dependencies, key, text),
      /** The council a new chat's first message names, before the chat exists. */
      newChat: (text: string, scope: DefinitionScope) => newChatCouncil(dependencies, text, scope),
    },
  };
};

export type Councils = ReturnType<typeof createCouncils>;

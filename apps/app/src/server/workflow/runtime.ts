import { mkdir } from 'node:fs/promises';

import { type AgentSettings } from '@visor/shared/types';
import { workflowLookup } from '@visor/shared/workflow-config';

import { type ChatScopes } from '@/server/chats/scope';
import { profilePaths } from '@/server/database/profile-paths';
import { type ApplicationModelState } from '@/server/models/application-models';
import { type ModelAvailabilityStore } from '@/server/models/model-availability';
import { requireAgentSettings } from '@/server/models/ticket-agent-settings';
import { requireRunnable } from '@/server/models/unattended-model';
import type { StoredRun } from '@/server/orchestration/documents';
import type { Config } from '@/server/runtime/config';
import type { FeatureContext } from '@/server/runtime/feature-context';
import { type ReadSettings } from '@/server/settings/repository';
import { createEngine } from '@/server/workflow/engine';
import { type SendNow } from '@/server/workflow/send-now';
import type { StageCouncil } from '@/server/workflow/transitions';
import { createWorkspaces, type Workspaces } from '@/server/workspaces/managed';
import type { ManagedCli } from '@/server/workspaces/managed-cli';

// A new conversation starts on a model that can run, or says why it can't.
const resolveAgentDefaults = async (
  modelState: ApplicationModelState,
  availability: Pick<ModelAvailabilityStore, 'read'>,
  readSettings: ReadSettings,
  requested?: AgentSettings,
) => {
  if (!requested) {
    await modelState.initialize();

    const settings = await modelState.initialAgentSettings();

    await requireRunnable(modelState, availability, settings);

    return settings;
  }

  const settings = await requireAgentSettings(modelState, requested);

  await requireRunnable(modelState, availability, settings);

  return { ...settings, fast: settings.fast ?? (await readSettings()).fastMode === true };
};

// The engine and workspaces reach the Harness, and each other, once the application has opened.
export const createWorkflow = ({
  config,
  readSettings,
  modelState,
  modelAvailability,
  managedCli,
  sendNow,
  scopes,
  releaseRemote,
  stageCouncil,
  ...late
}: FeatureContext & {
  /** Tells other instances a split's runs there have nobody to hand back to. */
  releaseRemote?: (
    origin: string,
    runs: readonly StoredRun[],
    remove?: boolean,
  ) => Promise<string[]>;
  workspaces: () => Workspaces;
  config: Config;
  readSettings: ReadSettings;
  modelState: ApplicationModelState;
  modelAvailability: Pick<ModelAvailabilityStore, 'read'>;
  managedCli?: (sourceRepo: string) => ManagedCli;
  sendNow: Pick<SendNow, 'send'>;
  scopes: ChatScopes;
  /** Puts up the card of the council a stage names as work reaches it. */
  stageCouncil: StageCouncil;
}) => {
  // General chats live beside the database, away from every repository. Board tasks without a
  // project research there too.
  const chatFolder = profilePaths(config.database).chats;

  const chatWorkspace = async () => {
    await mkdir(chatFolder, { recursive: true, mode: 0o700 });

    return chatFolder;
  };

  const workspaces = createWorkspaces({
    config,
    settings: readSettings,
    harness: late.harness,
    root: late.root,
    cliFor: managedCli,
  });

  const engine = createEngine({
    ...late,
    sendNow,
    agentDefaults: (requested) =>
      resolveAgentDefaults(modelState, modelAvailability, readSettings, requested),
    defaultMode: async () => (await readSettings()).workflowDefaultMode ?? 'manual',
    workflows: async () => workflowLookup(await readSettings()),
    chatWorkspace,
    scopes,
    stageCouncil,
    ...(releaseRemote ? { releaseRemote } : {}),
  });

  return { workspaces, engine };
};

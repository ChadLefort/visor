import { mkdir } from 'node:fs/promises';

import type { AgentSettings } from '@visor/shared/models/model-options';
import { workflowLookup } from '@visor/shared/workflow/workflow-config';

import type { ChatScopes } from '~/server/chats/scope';
import { profilePaths } from '~/server/database/profile-paths';
import type { ApplicationModelState } from '~/server/models/application-models';
import type { ManualCompactions } from '~/server/models/compaction/manual';
import type { ModelAvailabilityStore } from '~/server/models/model-availability';
import { requireAgentSettings } from '~/server/models/ticket-agent-settings';
import { requireRunnable } from '~/server/models/unattended-model';
import type { StoredRun } from '~/server/orchestration/documents';
import type { Config } from '~/server/runtime/config';
import type { FeatureContext } from '~/server/runtime/feature-context';
import { vmFolder } from '~/server/runtime/vm-folder';
import type { ReadSettings } from '~/server/settings/repository';
import type { listVms } from '~/server/vms/vm-cli';
import { createEngine } from '~/server/workflow/engine';
import type { RunCommand } from '~/server/workflow/owner-command';
import type { SendNow } from '~/server/workflow/send-now';
import type { StageCouncil } from '~/server/workflow/transitions';
import { createWorkspaces } from '~/server/workspaces/managed';
import type { Workspaces } from '~/server/workspaces/managed';
import type { ManagedCli } from '~/server/workspaces/managed-cli';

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

const chatWorkspace = (config: Config) => async () => {
  const directory = profilePaths(config.database).chats;

  await mkdir(directory, { recursive: true, mode: 0o700 });

  return directory;
};

export const createWorkflow = ({
  config,
  readSettings,
  modelState,
  modelAvailability,
  managedCli,
  vms,
  runCommand,
  sendNow,
  compactions,
  scopes,
  releaseRemote,
  stageCouncil,
  ...late
}: FeatureContext & {
  releaseRemote: (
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
  vms: typeof listVms;
  runCommand: RunCommand;
  sendNow: Pick<SendNow, 'send'>;
  compactions: Pick<ManualCompactions, 'compact'>;
  scopes: ChatScopes;
  stageCouncil: StageCouncil;
}) => {
  const workspaces = createWorkspaces({
    config,
    settings: readSettings,
    harness: late.harness,
    root: late.root,
    cliFor: managedCli,
    vmFolder: vmFolder(),
    vms,
  });

  const engine = createEngine({
    ...late,
    sendNow,
    compactions,
    runCommand,
    agentDefaults: (requested) =>
      resolveAgentDefaults(modelState, modelAvailability, readSettings, requested),
    defaultMode: async () => (await readSettings()).workflowDefaultMode ?? 'manual',
    workflows: async () => workflowLookup(await readSettings()),
    chatWorkspace: chatWorkspace(config),
    scopes,
    stageCouncil,
    releaseRemote,
  });

  return { workspaces, engine };
};

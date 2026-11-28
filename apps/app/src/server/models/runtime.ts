import { join } from 'node:path';

import { BACKGROUND_CONTEXT } from '@earendil-works/chord/context';
import { AgentDoc, type Conversation, type Harness } from '@earendil-works/pi-durable';
import { getLogger } from '@logtape/logtape';
import { hasAntigravityLogin, readAntigravityUsage } from '@visor/antigravity/usage';
import {
  APP_USAGE_FAMILIES,
  OWN_USAGE_FAMILIES,
  PI_USAGE_FAMILIES,
} from '@visor/shared/models/provider-usage';
import { type AgentSettings } from '@visor/shared/types';

import { projectFolders } from '~/server/chats/projects';
import { cliExecutable } from '~/server/cli/executable';
import { readTicketState } from '~/server/conversations/tickets';
import { profilePaths } from '~/server/database/profile-paths';
import { createGithubFetch } from '~/server/github/rest';
import { createApplicationModelCatalog } from '~/server/models/application-model-catalog';
import { type ApplicationModelState } from '~/server/models/application-models';
import { createDiscoveryCredentials } from '~/server/models/discovery-storage';
import { type ModelAvailabilityStore } from '~/server/models/model-availability';
import type { ApplicationModelsOptions } from '~/server/models/model-runtime';
import { updateTicketAgentSettings } from '~/server/models/ticket-agent-settings';
import { requireRunnable } from '~/server/models/unattended-model';
import {
  copilotUsageSources,
  saveCopilotOrganization,
  usageAccountsPath,
} from '~/server/models/usage/copilot-source';
import {
  createProviderUsage,
  type ProviderUsageSelection,
  USAGE_TTL_MS,
} from '~/server/models/usage/provider-usage';
import { requireProject } from '~/server/repositories/repositories';
import { runningBundle } from '~/server/runtime/app-bundle';
import type { Config } from '~/server/runtime/config';
import { serialize } from '~/server/runtime/serialize';
import { type ReadSettings, type SettingsRepository } from '~/server/settings/repository';
import { type Engine } from '~/server/workflow/engine';
import {
  loadAgentCatalog,
  mentionAgentDefinitions,
} from '~/server/workflow/subagents/agent-catalog';

const context = BACKGROUND_CONTEXT;
const logger = getLogger(['visor', 'models', 'usage']);

type ModelReadDependencies = {
  config: Config;
  harness: Harness;
  root: Conversation;
  engine: Engine;
  readSettings: ReadSettings;
  modelState: ApplicationModelState;
  modelAvailability: ModelAvailabilityStore;
  settings: Pick<SettingsRepository, 'favorites' | 'chosenModels'>;
  options: { modelOptions?: ApplicationModelsOptions };
};

// Each provider keeps to its reader's own wait between reads, so checking five times as often reads
// each one again soon after its wait is over.
const BACKGROUND_REFRESH_MS = USAGE_TTL_MS / 5;

// Usage comes through Visor's own CLI; tests pass a stand-in.
export const createUsageReader = (config: Config, modelOptions?: ApplicationModelsOptions) => {
  const providerUsage = createProviderUsage({
    cacheFile: profilePaths(config.database).providerUsage,
    // Antigravity's limits come from its own server, which only the app signs in to.
    appReader: (_family, signal) => readAntigravityUsage(createDiscoveryCredentials(), signal),
    ...modelOptions?.providerUsage,
    // Found on each read, so fixing VISOR_CLI_PATH needs no restart; Settings, Projects says why
    // it can't be used meanwhile.
    executable: modelOptions?.cliExecutable ?? (() => cliExecutable()),
    fallback: {
      // The visor the app ships, when VISOR_CLI_PATH names one too old to read usage.
      fallback: () => {
        const { tools } = runningBundle();

        return tools ? join(tools, 'visor') : undefined;
      },
      outdated: (executable, fallback) =>
        logger.warn(
          fallback
            ? 'The visor at {executable} is older than this Visor, so usage is read through the app’s own visor at {fallback}.'
            : 'The visor at {executable} is older than this Visor and can’t read usage; rebuild it.',
          { executable, fallback },
        ),
    },
  });

  const accounts = modelOptions?.usageAccounts?.file ?? usageAccountsPath();
  const github = modelOptions?.usageAccounts?.github ?? createGithubFetch();

  // Every provider read so far is read again every few minutes, whether or not a page is open, so
  // the usage shown is never older than that. Each provider's own wait between reads still applies.
  const timer = setInterval(providerUsage.readAgain, BACKGROUND_REFRESH_MS);

  timer.unref?.();

  return {
    read: (selection?: ProviderUsageSelection) => providerUsage.readSnapshot(selection),
    refresh: () => providerUsage.refresh(),
    copilotSources: (signal?: AbortSignal) => copilotUsageSources(accounts, github, signal),
    /** Reads Copilot's usage from another pool from now on, in Visor and every visor. */
    setCopilotOrganization: async (organization: string | null) => {
      await saveCopilotOrganization(accounts, organization);
      providerUsage.forget('github-copilot');
    },
    close: () => {
      clearInterval(timer);

      return providerUsage.close();
    },
  };
};

export type UsageReader = ReturnType<typeof createUsageReader>;

// Both Anthropic logins, which visor reads itself, then each provider pi-usage reads that Pi has a
// credential for, checked without refreshing a sign-in, then the ones the app reads, which need
// the owner's own sign-in so that asking for their limits never starts a server for nobody.
const usageProviders = async (modelState: ApplicationModelState) => {
  const signedIn = await Promise.all(
    PI_USAGE_FAMILIES.map(async (provider) =>
      (await modelState.runtimeModels.checkAuth(provider).catch(() => undefined)) ? [provider] : [],
    ),
  );

  return [
    ...OWN_USAGE_FAMILIES,
    ...signedIn.flat(),
    ...((await hasAntigravityLogin(createDiscoveryCredentials())) ? APP_USAGE_FAMILIES : []),
  ];
};

// Account limits for every signed-in provider, for the Usage view and iPhone Home ring.
const readUsageView = async (usage: UsageReader, modelState: ApplicationModelState) => {
  const [providers, defaults] = await Promise.all([
    usageProviders(modelState),
    modelState.initialAgentSettings().catch(() => undefined),
  ]);

  return providers.map((provider) =>
    usage.read({
      provider,
      ...(defaults && provider === defaults.provider ? { modelId: defaults.modelId } : {}),
    }),
  );
};

// The model a new chat starts with, and that provider's account limits.
const readChatAgent = async (
  modelState: ApplicationModelState,
  usage: UsageReader,
  provider?: string,
  modelId?: string,
) => {
  await modelState.initialize();

  const settings = await modelState.initialAgentSettings();
  const chosenProvider = provider ?? settings.provider;
  const chosenModelId = provider ? modelId : (modelId ?? settings.modelId);

  return {
    settings,
    usage: usage.read({ provider: chosenProvider, modelId: chosenModelId }),
  };
};

const readAgentDefinitions = async (
  { config, harness, root, engine, readSettings }: ModelReadDependencies,
  key?: string,
  project?: string,
) => {
  const settings = await readSettings();
  const conversation = key ? await engine.conversationFor(key) : undefined;

  const ticket = conversation
    ? await harness.commit((tx) => readTicketState(tx, conversation.id), context)
    : undefined;

  const scope = ticket
    ? { workspace: ticket.workspace ?? ticket.repository, sourceProject: ticket.repository }
    : {
        workspace: project
          ? requireProject(await projectFolders(harness, root, context), project)
          : undefined,
      };

  return mentionAgentDefinitions(
    await loadAgentCatalog(scope, {
      agentsRoot: settings.agentsRoot,
      profileAgents: profilePaths(config.database).agents,
    }),
  );
};

// A chat's next message goes to its model only while that model can run.
const checkConversationModel = async (
  { harness, engine, modelState, modelAvailability }: ModelReadDependencies,
  key: string,
) => {
  // One that isn't there is the send's to report.
  const conversation = await engine.conversationFor(key).catch(() => undefined);

  if (!conversation) return;

  const agent = await harness.snapshot(AgentDoc, conversation.id, context);

  if (!agent?.model) return;

  await requireRunnable(modelState, modelAvailability, {
    ...agent.model,
    thinkingLevel: agent.thinkingLevel ?? 'off',
  });
};

export const createModelReads = (core: ModelReadDependencies, usage: UsageReader) => {
  const { harness, engine, modelState } = core;

  const models = createApplicationModelCatalog({
    state: modelState,
    modelOptions: core.options.modelOptions,
    favoriteRepository: core.settings.favorites,
    chosenModels: core.settings.chosenModels,
    harness,
    context,
    findConversation: engine.conversationFor,
    serialize,
  });

  return {
    updateSettings: createTicketSettingsUpdater(core),
    agentDefinitions: (key?: string, project?: string) => readAgentDefinitions(core, key, project),
    modelsForTicket: models.modelsForTicket,
    modelsForSettings: models.modelsForSettings,
    availableModels: models.availableModels,
    chatAgent: (provider?: string, modelId?: string) =>
      readChatAgent(modelState, usage, provider, modelId),
    usage: () => readUsageView(usage, modelState),
    refreshUsage: () => {
      usage.refresh();

      return readUsageView(usage, modelState);
    },
    copilotUsageSources: usage.copilotSources,
    setCopilotUsage: usage.setCopilotOrganization,
    setSettingsModelFavorite: models.setSettingsModelFavorite,
    setModelFavorite: models.setModelFavorite,
    modelVisibility: models.modelVisibility,
    setProviderModels: models.setProviderModels,
    checkConversationModel: (key: string) => checkConversationModel(core, key),
    /** The owner thinks a refused model works again: its mark goes, and the next run tries it. */
    retryModel: (model: { provider: string; modelId: string }) =>
      core.modelAvailability.clear(model),
  };
};

const createTicketSettingsUpdater =
  ({ engine, modelState }: Pick<ModelReadDependencies, 'engine' | 'modelState'>) =>
  (key: string, input: AgentSettings) =>
    updateTicketAgentSettings(
      { state: modelState, context, findConversation: engine.conversationFor, serialize },
      key,
      input,
    );

import { tmpdir } from 'node:os';

import { BACKGROUND_CONTEXT, withAbortSignal } from '@earendil-works/chord/context';
import { getLogger } from '@logtape/logtape';
import { antigravityProvider } from '@visor/antigravity/provider';
import { memoryLimits } from '@visor/shared/agents/memory';
import { searchEngineOf } from '@visor/shared/browser/search-engine';
import type { ArchivedQuery } from '@visor/shared/chats/archive';
import type { NewChatInput } from '@visor/shared/chats/chats';
import type { CreateTicket, Ticket } from '@visor/shared/chats/ticket';
import type { Message } from '@visor/shared/chats/transcript';
import { mentionInstances } from '@visor/shared/composer/mentions';
import { conversationsOf } from '@visor/shared/home/dashboard';
import type { Dashboard } from '@visor/shared/home/dashboard';
import type { LinkView } from '@visor/shared/link/link';
import { DEFAULT_APNS_RELAY_URL } from '@visor/shared/notifications/push';
import type { LinkedActivity } from '@visor/shared/notifications/push';
import { RequestError } from '@visor/shared/responses';
import type { SettingsValues } from '@visor/shared/settings/settings';
import { workflowLookup } from '@visor/shared/workflow/workflow-config';

import { localImage } from '~/lib/http/response.server';
import { createAntigravity } from '~/server/antigravity/antigravity';
import { chatReadOnly } from '~/server/antigravity/limits';
import { autoArchive, createArchive } from '~/server/archive/archive';
import { readArchivedPage } from '~/server/archive/page';
import { createShippedArchive } from '~/server/archive/shipped';
import type { OwnerPrincipal } from '~/server/auth/principal';
import { createAutomaticRunGate } from '~/server/automation/gate';
import { createBackupService } from '~/server/backups/service';
import { openBeszel } from '~/server/beszel/service';
import { createBrowserExtension } from '~/server/browser-extension/service';
import type { ConnectedTabControl } from '~/server/browser-extension/tools';
import { createBrowserActions } from '~/server/browser/actions';
import { createBrowserRelay } from '~/server/browser/native-relay';
import { createRelayedPanes } from '~/server/browser/relay/client';
import { createLentPanes } from '~/server/browser/relay/host';
import { createCalendarActions } from '~/server/calendar/actions';
import {
  createCalendarFeature,
  createCalendarServices,
  followMovedEvents,
} from '~/server/calendar/runtime';
import type { CalendarSourcesReader } from '~/server/calendar/sources';
import { createChatStarter } from '~/server/chats/actions';
import { createFlowActions } from '~/server/chats/flow';
import { createInstanceRoute } from '~/server/chats/instance-route';
import { createChatTurns, createLinkedChatServices } from '~/server/chats/linked-runtime';
import { createProfileProjects, createProjectActionsView } from '~/server/chats/project-runtime';
import { checkProjectSettings } from '~/server/chats/project-settings';
import {
  leaveVm,
  projectVmOf,
  readNamedProjects,
  readProjectDirectories,
  worktreeDirectoryOf,
} from '~/server/chats/projects';
import { createChatPruner } from '~/server/chats/prune';
import { createPullTicketLinker } from '~/server/chats/pull-ticket';
import { createChatTurnReader, idleChatWait } from '~/server/chats/read-turn';
import type { ChatTurnReader } from '~/server/chats/read-turn';
import { createChatRemoval, createRemovableRuns } from '~/server/chats/remove';
import type { ChatRemoval } from '~/server/chats/remove';
import { createChatScopes } from '~/server/chats/scope';
import { ensureChatPruner, relinkGeneralChats, sweepRemovedChats } from '~/server/chats/startup';
import { createCopilotServer } from '~/server/code/lsp/copilot';
import { languageServer } from '~/server/code/lsp/servers';
import { createLspSessions } from '~/server/code/lsp/sessions';
import { createCodeView } from '~/server/code/view';
import { createShellTask } from '~/server/conversation-shell/task';
import { createConversationActions } from '~/server/conversations/actions';
import { readBoardItems } from '~/server/conversations/board-items';
import { createChatFinder, createChatSearch } from '~/server/conversations/search';
import { createConversationViews } from '~/server/conversations/view';
import { createCouncils } from '~/server/council/runtime';
import { createScheduledChats } from '~/server/crons/runtime';
import { readBoardKeys } from '~/server/dashboard/board';
import { createDashboardReader } from '~/server/dashboard/view';
import { profilePaths } from '~/server/database/profile-paths';
import { createDeviceScreens } from '~/server/devices/screens';
import type { DeviceScreens } from '~/server/devices/screens';
import { createDevices } from '~/server/devices/service';
import { checkOwnerDirectory } from '~/server/directories/owner-directories';
import { createDiscordReplies } from '~/server/discord/replies';
import { openDiscord } from '~/server/discord/runtime';
import type { DiscordService } from '~/server/discord/service';
import { errorReporter } from '~/server/error-reports/reporter';
import { createRunStats } from '~/server/error-reports/run-stats';
import { createErrorReports } from '~/server/error-reports/runtime';
import { createConfinement } from '~/server/files/confinement';
import type { Confinement } from '~/server/files/confinement';
import { readFrameChat } from '~/server/frame/chat';
import { openFrame } from '~/server/frame/runtime';
import { createMemoryAvatarRows } from '~/server/git/avatar-rows';
import { createAvatars } from '~/server/git/avatars';
import { gitDependencies } from '~/server/git/checkouts';
import { repositoryIdentity } from '~/server/git/repository-identity';
import { createGit } from '~/server/git/service';
import { createGoogleServices, openGoogle } from '~/server/google/runtime';
import { createHeartbeat } from '~/server/heartbeat/runtime';
import { createHeartbeatService } from '~/server/heartbeat/service';
import { createHomeAssistantClient } from '~/server/home-assistant/client';
import { createHomeAssistantConfigStore } from '~/server/home-assistant/config';
import { openHomeAssistant } from '~/server/home-assistant/runtime';
import { abandonVoiceWaits } from '~/server/home-assistant/voice';
import { createHomepageService } from '~/server/homepage/service';
import { openImmich } from '~/server/immich/service';
import { checkInstances } from '~/server/instances/check';
import { createInstanceStatus } from '~/server/instances/status';
import { createCouncilFiles } from '~/server/instructions/council-files';
import { definitionsToGive, keepGivenDefinitions } from '~/server/instructions/given-definitions';
import { createInstructions } from '~/server/instructions/instructions';
import { createSubagentFiles } from '~/server/instructions/subagent-files';
import { createIntegrations, createPanels, requireJiraView } from '~/server/integrations/runtime';
import type { Integrations } from '~/server/integrations/runtime';
import { createTicketLinks } from '~/server/integrations/ticket-links';
import { forgetBoards } from '~/server/jira/boards';
import { makeJiraChange } from '~/server/jira/changes';
import { readCliLogin } from '~/server/jira/cli-login';
import { createJiraWatcher } from '~/server/jira/jira';
import { openJiraLogins } from '~/server/jira/login';
import {
  createJiraCandidateStore,
  createTicketAdmission,
  ensureJiraWatcher,
} from '~/server/jira/runtime';
import type { TicketAdmission } from '~/server/jira/runtime';
import {
  createApplicationLink,
  linkForSharing,
  linkIdentity,
  pairingSelf,
} from '~/server/link/application-link';
import { linkedItems, runsInVms, standingsIn } from '~/server/link/items';
import { createPairing } from '~/server/link/pairing';
import type { LinkService } from '~/server/link/service';
import { createBackground } from '~/server/local-backend/background';
import { localTaskActions } from '~/server/local-tasks/runtime';
import { createMcpAccess } from '~/server/mcp/access';
import { createMcpChats } from '~/server/mcp/chats';
import { createMemoryMcpClientRows } from '~/server/mcp/client-rows';
import { createMcpGate } from '~/server/mcp/gate';
import { visorTools } from '~/server/mcp/tools';
import { createMemoryActions } from '~/server/memory/actions';
import { createMemoryFiles } from '~/server/memory/files';
import { createGivenMemory } from '~/server/memory/given';
import { createMemoryGiving } from '~/server/memory/giving';
import { createMemoryReview } from '~/server/memory/review/runtime';
import { createMemoryReviewService } from '~/server/memory/review/service';
import { createApplicationModelState, harnessModels } from '~/server/models/application-models';
import type { ApplicationModelState } from '~/server/models/application-models';
import { createClaudeModels } from '~/server/models/claude-code/listed-models';
import { createCommitMessageCompleter } from '~/server/models/commit-completion';
import { compactionSettings, createEarlySummaries } from '~/server/models/compaction/compaction';
import { createManualCompactions } from '~/server/models/compaction/manual';
import { createFastMode } from '~/server/models/fast-mode';
import { createModelAvailability } from '~/server/models/model-availability';
import { createModelReads, createUsageReader } from '~/server/models/runtime';
import { createPromptCache } from '~/server/models/settings/prompt-cache';
import { guardStalls } from '~/server/models/stall-guard';
import { chosenAgentSettings, requireAgentSettings } from '~/server/models/ticket-agent-settings';
import { createUnattendedAgent } from '~/server/models/unattended-model';
import { openNeeds } from '~/server/needs/runtime';
import type { NeedsService } from '~/server/needs/service';
import { createReleaseCheck } from '~/server/new-release/check';
import { createGroupUpdate, offeredUpdate } from '~/server/new-release/group-update';
import { createLatestHeard, newestOf } from '~/server/new-release/latest-heard';
import { createUpdater } from '~/server/new-release/updater';
import { startNoticeTracking } from '~/server/notices/cleared';
import { createNoticeContext } from '~/server/notices/context';
import { createDismissalSync } from '~/server/notices/dismissal-sync';
import { noticeDismissals } from '~/server/notices/need-dismissals';
import { cloneRepository } from '~/server/orchestration/clone';
import { peersOf, releaseRemote } from '~/server/orchestration/remote-runs';
import { createOrchestration } from '~/server/orchestration/runtime';
import { createPiFork } from '~/server/pi-handoff/runtime';
import { createPinContext } from '~/server/pins/context';
import { linkedSourceNote } from '~/server/planning/content';
import { createLinkedRecords } from '~/server/planning/linked-records';
import { ownerPlanning } from '~/server/planning/owner-tools';
import { createProjectFiles } from '~/server/project-files/giving';
import { createProjectFilesInVm } from '~/server/project-files/in-vm';
import { createPushService } from '~/server/push/service';
import { PUSH_ROW } from '~/server/push/stored-devices';
import { projectWorktrees } from '~/server/repositories/worktrees';
import { createAgentPanes } from '~/server/rex/agent-panes';
import type { AgentPanes } from '~/server/rex/agent-panes';
import { createRexBridge } from '~/server/rex/bridge';
import { createRexNotifier } from '~/server/rex/notifications';
import { rexSocket } from '~/server/rex/socket';
import { createToolRegistry } from '~/server/runtime/extensions';
import type { FeatureContext } from '~/server/runtime/feature-context';
import { openHarness, openStorage } from '~/server/runtime/harness';
import type { ProfileSetup } from '~/server/runtime/harness';
import { homeDirectory } from '~/server/runtime/home';
import { createLifecycle } from '~/server/runtime/lifecycle';
import type { Lifecycle } from '~/server/runtime/lifecycle';
import type { ApplicationOptions } from '~/server/runtime/options';
import { reviveCutOffTasks } from '~/server/runtime/revive';
import { startupBuild, timeStartupAsync } from '~/server/runtime/startup-timing';
import { vmFolder, vmHere } from '~/server/runtime/vm-folder';
import { createNativeToolsGate } from '~/server/sandbox/native-tools';
import { prepareShellExecution } from '~/server/sandbox/tools';
import { createProfileScripts } from '~/server/scripts/runtime';
import { createSectionContext } from '~/server/sections/sections';
import type { ReadSettings } from '~/server/settings/repository';
import { createSettingsFeature } from '~/server/settings/runtime';
import { createCapabilitiesReader } from '~/server/setup/capabilities';
import { createSetup } from '~/server/setup/setup';
import { createCliSkills } from '~/server/setup/skills';
import { createSharingService } from '~/server/sharing/service';
import type { SharingService } from '~/server/sharing/service';
import { createServiceKinds } from '~/server/sites/service-kinds';
import { createSites } from '~/server/sites/sites';
import type { Sites } from '~/server/sites/sites';
import { setSkillSlashOnly } from '~/server/skills/catalog';
import { createSpeechActions } from '~/server/speech/actions';
import { readDictation } from '~/server/speech/chosen-dictation';
import { readVoice } from '~/server/speech/chosen-voice';
import { createSpeech } from '~/server/speech/speech';
import { removeImagesBefore } from '~/server/storage/rows';
import { createStorageService } from '~/server/storage/service';
import { createTerminalChatService } from '~/server/terminal-chat/service';
import { createAgentLauncher } from '~/server/terminals/agents';
import { createTerminals } from '~/server/terminals/sessions';
import { createTodoActions } from '~/server/todos/actions';
import type { TodoPeers } from '~/server/todos/peer-start';
import { createTodoStart } from '~/server/todos/start';
import { createUploads } from '~/server/uploads/uploads';
import { createMemoryKeptUsageRows } from '~/server/usage-history/kept-rows';
import { createUsageHistory } from '~/server/usage-history/service';
import { createVault } from '~/server/vault/bitwarden';
import { createVaultConfigStore } from '~/server/vault/config';
import { createVaultService } from '~/server/vault/service';
import { createTicketWork } from '~/server/vm-branches/work';
import {
  agentForVm,
  modelsToGive,
  offeredModel,
  refusedForVm,
  requireModelForVm,
} from '~/server/vm-models/offers';
import { createModelsInVm } from '~/server/vm-models/runtime';
import type { ModelsInVm } from '~/server/vm-models/runtime';
import { createAllowedPlaces } from '~/server/vm-outside/places';
import { createInsideVm, createOutsideServices } from '~/server/vm-outside/runtime';
import { createVmRuns } from '~/server/vm-runs/vm-runs';
import { createTicketAdmitter } from '~/server/vm-tickets/admit';
import { createTicketGrants } from '~/server/vm-tickets/grants';
import type { ForHost } from '~/server/vm-visors/guest-route';
import { cronsVmPath } from '~/server/vm-visors/paths';
import { createVmVisors } from '~/server/vm-visors/service';
import type { VmVisors } from '~/server/vm-visors/service';
import { addVmWorktree } from '~/server/vm-visors/worktree';
import { holdOldVmWork } from '~/server/vms/runs-here';
import { listVms } from '~/server/vms/vm-cli';
import { createVms } from '~/server/vms/vms';
import { createPaneHosts } from '~/server/window-panes/hosts';
import type { WindowPanes } from '~/server/window-panes/tools';
import type { AdmissionLink, Engine } from '~/server/workflow/engine';
import { createWorkflow } from '~/server/workflow/runtime';
import { createSendNow } from '~/server/workflow/send-now';
import { createWorkspaceActions } from '~/server/workspaces/actions';
import type { Workspaces } from '~/server/workspaces/managed';
import { createHookSkipping, skipHooksOfVmTickets } from '~/server/workspaces/vm-worktrees';

import { conversationCache, countCommits } from './commits';
import type { CommitCounts } from './commits';

const logger = getLogger(['visor', 'runtime', 'application']);

const context = BACKGROUND_CONTEXT;

type LateParts = {
  runtime: Runtime;
  discord: DiscordService;
  removeChat: ChatRemoval;
  link: LinkService;
  connectedTabs: ConnectedTabControl;
  windowPanes: WindowPanes;
  deviceScreens: DeviceScreens;
  needs: NeedsService;
  vmVisors: VmVisors;
};

const NOT_OPEN: Record<keyof LateParts, string> = {
  runtime: 'The Harness is',
  discord: 'Discord is',
  removeChat: 'Chat removal is',
  link: 'Linked instances are',
  connectedTabs: 'Connected tabs are',
  windowPanes: 'Mac windows are',
  deviceScreens: 'Devices are',
  needs: 'Needs you is',
  vmVisors: 'The chats in VMs are',
};

type LateServices = FeatureContext & {
  engine: () => Engine;
  workspaces: () => Workspaces;
  discord: () => DiscordService;
  createTicket: (input: CreateTicket) => ReturnType<TicketAdmission>;
  removeChat: ChatRemoval;
  link: () => LinkService;
  connectedTabs: () => ConnectedTabControl;
  windowPanes: () => WindowPanes;
  deviceScreens: () => DeviceScreens;
  needs: () => NeedsService;
  vmVisors: () => VmVisors;
};

const createLateServices = () => {
  const opened: Partial<LateParts> = {};

  const get = <K extends keyof LateParts>(name: K): LateParts[K] => {
    const part = opened[name];

    if (part === undefined) throw new Error(`${NOT_OPEN[name]} not available during startup.`);

    return part;
  };

  const late: LateServices = {
    harness: () => get('runtime').harness,
    root: () => get('runtime').root,
    context,
    engine: () => get('runtime').engine,
    workspaces: () => get('runtime').workspaces,
    discord: () => get('discord'),
    createTicket: (input) => get('runtime').createTicket(input),
    removeChat: (key, options) => get('removeChat')(key, options),
    link: () => get('link'),
    connectedTabs: () => get('connectedTabs'),
    windowPanes: () => get('windowPanes'),
    deviceScreens: () => get('deviceScreens'),
    needs: () => get('needs'),
    vmVisors: () => get('vmVisors'),
  };

  return { opened, late };
};

const createLocalServices = (
  options: ApplicationOptions,
  store: FeatureContext,
  lifecycle: Lifecycle,
) => {
  const { config, secrets } = options;
  const homeConfig = createHomeAssistantConfigStore(secrets('home-assistant'));
  const homeClient = createHomeAssistantClient(homeConfig.read, options.homeAssistantFetch);

  const googleServices = createGoogleServices(secrets, options);
  const { googleConfig, google } = googleServices;

  const scripts = createProfileScripts(
    profilePaths(config.database).root,
    homeConfig,
    googleConfig,
    google,
  );

  const choices = {
    chosenVoice: () => readVoice(store),
    chosenDictation: () => readDictation(store),
  };

  const speech =
    options.speech?.(choices) ??
    createSpeech({ folder: profilePaths(config.database).voice, ...choices });

  const immich = openImmich({
    row: secrets('immich'),
    folder: profilePaths(config.database).framePhotos,
    ...(options.immichFetch ? { fetch: options.immichFetch } : {}),
  });

  const beszel = openBeszel({
    row: secrets('beszel'),
    ...(options.beszelFetch ? { fetch: options.beszelFetch } : {}),
  });

  lifecycle.closes(() => beszel.close());

  const vaultConfig = createVaultConfigStore(secrets('vault'));

  const vault = createVault({
    config: vaultConfig.read,
    folder: profilePaths(config.database).vault,
    binary: options.bitwarden,
  });

  return {
    secrets,
    homeConfig,
    homeClient,
    scripts,
    speech,
    vaultConfig,
    vault,
    immich,
    beszel,
    ...googleServices,
  };
};

type LocalServices = ReturnType<typeof createLocalServices>;

type BackgroundDependencies = {
  options: ApplicationOptions;
  readSettings: ReadSettings;
  modelState: ApplicationModelState;
  integrations: Integrations;
  local: LocalServices;
  late: LateServices;
  calendarSources: CalendarSourcesReader;
  confinement: Confinement;
  modelsInVm: ModelsInVm | undefined;
};

const createRoutes = (
  {
    options,
    late,
    readSettings,
  }: Pick<BackgroundDependencies, 'options' | 'late' | 'readSettings'>,
  here: Parameters<typeof createInstanceRoute>[0]['here'],
) => {
  const insideVm = vmFolder() ? createInsideVm(late) : undefined;

  const outward = createInstanceRoute({
    link: late.link,
    self: async () => ({ ...linkIdentity(await readSettings()), url: '' }),
    here,
  });

  return {
    insideVm,
    instanceRoute: insideVm?.route ?? outward,
    forVms: createOutsideServices(
      late,
      outward,
      cronsVmPath(profilePaths(options.config.database).root),
    ),
  };
};

const createStartedChats = (
  { options, late, readSettings, modelState, local }: BackgroundDependencies,
  agent: ReturnType<typeof createUnattendedAgent>,
  readChatTurn: ChatTurnReader,
  gate: ReturnType<typeof createAutomaticRunGate>,
) => {
  const scheduled = createScheduledChats(
    {
      late,
      scripts: local.scripts,
      readSettings,
      profileAgents: profilePaths(options.config.database).agents,
      modelState,
      agent,
      owner: options.owner,
      now: options.now,
    },
    readChatTurn,
    gate,
  );

  const temp = options.transferDirectory ?? tmpdir();

  const { insideVm, instanceRoute, forVms } = createRoutes({ options, late, readSettings }, () => ({
    ...linked.linkedChats,
    ...doors.vmDoor,
    ...doors.fromVmDoor,
    bundleFor: orchestration.peerRuns.bundleFor,
    repositoryFor: orchestration.peerRuns.repositoryFor,
  }));

  const vmRuns = createVmRuns({
    ...late,
    passing: () => late.vmVisors().passing,
    fetchBundle: instanceRoute.fetchBundle,
    outside: () => forVms.outside,
    tickets: () => late.vmVisors().tickets,
    requireModelForVm: (model) => requireModelForVm(modelState, model),
    temp,
    retryMs: options.orchestrationTimings?.vmRetryMs,
  });

  const orchestration = createOrchestration({
    late,
    route: instanceRoute,
    inVm: insideVm !== undefined,
    modelState,
    readSettings,
    startChat: scheduled.startChat,
    timings: options.orchestrationTimings,
    ...(options.owner ? { owner: options.owner } : {}),
    directoryRules: ownerDirectoryRules(options),
    clone: options.cloneRepository ?? cloneRepository,
    temp,
  });

  const linked = createLinkedChatServices(
    {
      late,
      modelState,
      instancesFor: orchestration.instancesFor,
      route: instanceRoute,
    },
    scheduled.startChat,
    readChatTurn,
  );

  const doors = forVms.doors(
    { vmChatFor: linked.vmChatFor, vmRuns },
    () => linked.linkedChats,
    orchestration.peerRuns,
  );

  return {
    scheduled,
    linked,
    orchestration,
    vmRuns,
    ...doors,
    instanceRoute,
    insideVm,
    vmOutside: forVms.outside,
  };
};

type ReviewParts = Parameters<typeof createMemoryReview>;

const createMemory = (
  {
    options,
    late,
    readSettings,
  }: Pick<BackgroundDependencies, 'options' | 'late' | 'readSettings'>,
  agent: ReviewParts[0]['agent'],
  readTurn: ReviewParts[1],
  gate: ReviewParts[2],
) => {
  const projects = readNamedProjects(late);

  const memoryFiles = createMemoryFiles(profilePaths(options.config.database).memory, async () =>
    memoryLimits(await readSettings(), await projects()),
  );

  const givenMemory = vmFolder()
    ? createGivenMemory({ ...late, settings: readSettings })
    : undefined;

  const agentMemory = {
    ...(givenMemory?.agent ?? {
      files: memoryFiles,
      search: createChatSearch(late.harness, late.root),
    }),
    root: () => late.root().id,
  };

  const memoryReviewTask = createMemoryReview(
    { late, files: memoryFiles, projects, agent },
    readTurn,
    gate,
  );

  return { memoryFiles, agentMemory, givenMemory, memoryReviewTask };
};

type BackgroundMonitorInputs = {
  agent: ReturnType<typeof createUnattendedAgent>;
  readChatTurn: ChatTurnReader;
  gate: ReturnType<typeof createAutomaticRunGate>;
  retained: ReturnType<typeof createStartedChats>['scheduled']['planning']['retainedConversations'];
};

const createBackgroundMonitors = (
  dependencies: BackgroundDependencies,
  { agent, readChatTurn, gate, retained }: BackgroundMonitorInputs,
) => {
  const { options, late, readSettings, modelState, local } = dependencies;

  const discordReplyTask = createDiscordReplies({
    discord: late.discord,
    speech: local.speech,
    readTurn: readChatTurn,
    waitForIdle: idleChatWait(late),
    inVms: late.vmVisors,
    store: late,
    confinement: dependencies.confinement,
  });

  const memory = createMemory(dependencies, agent, readChatTurn, gate);
  const instructions = createInstructions(profilePaths(options.config.database).root);

  const heartbeatTask = createHeartbeat(
    {
      late,
      github: dependencies.integrations.github,
      agent,
      calendarSources: dependencies.calendarSources,
    },
    readChatTurn,
    gate,
  );

  const chatPruner = createChatPruner({
    harness: late.harness,
    root: late.root,
    readSettings,
    readTurn: readChatTurn,
    remove: async (key) => {
      await late.removeChat(key);
    },
    retained,
    trimScreenshots: async (before) => {
      if (options.storageRows) await removeImagesBefore(options.storageRows, before);
    },
    context,
  });

  return {
    discordReplyTask,
    ...memory,
    instructions,
    heartbeatTask,
    chatPruner,
    council: createCouncils({
      late,
      readSettings,
      modelState,
      database: options.config.database,
      inVm: dependencies.modelsInVm !== undefined,
      vms: vmsOf({ options }),
      install: options.councilInstall,
    }),
  };
};

const createBackgroundTasks = (dependencies: BackgroundDependencies) => {
  const { options, late, readSettings, modelState } = dependencies;

  const modelAvailability = createModelAvailability(late);
  const agent = createUnattendedAgent(modelState, modelAvailability);

  const jiraWatcher = createJiraWatcher(
    options.config.jiraIntervalMs,
    async (input) => {
      await agent({ source: 'workflow', label: 'Jira tickets', view: 'models' }, undefined, false);

      return late.createTicket(input);
    },
    dependencies.integrations.jiraReader,
    () => dependencies.integrations.jiraBoard(),
    dependencies.integrations.jiraLogin,
  );

  const readChatTurnHere = createChatTurnReader(late);

  const readChatTurn: ChatTurnReader = async (chat) =>
    (await late.vmVisors().holds(chat)) ? late.vmVisors().readTurn(chat) : readChatTurnHere(chat);

  const findChatHere = createChatFinder(late.harness, late.root);

  const chatAnswers = {
    find: async (...asked: Parameters<typeof findChatHere>) =>
      (await late.vmVisors().holds(asked[0])) || findChatHere(...asked),
    ...createChatTurns(late, readChatTurnHere),
  };

  const gate = createAutomaticRunGate({
    harness: late.harness,
    root: late.root,
    context,
    readSettings,
    now: options.now ?? Date.now,
  });

  const { scheduled, linked, ...split } = createStartedChats(
    dependencies,
    agent,
    readChatTurn,
    gate,
  );

  const monitors = createBackgroundMonitors(dependencies, {
    agent,
    readChatTurn,
    gate,
    retained: scheduled.planning.retainedConversations,
  });

  return {
    jiraWatcher,
    modelAvailability,
    unattendedAgent: agent,
    ...scheduled,
    readChatTurn,
    chatAnswers,
    ...linked,
    ...split,
    ...monitors,
  };
};

const prepareSandbox = (config: ApplicationOptions['config']) => ({
  confinement: createConfinement(profilePaths(config.database).memory),
  nativeTools: createNativeToolsGate(),
});

const createOwnerShell = (late: LateServices) =>
  createShellTask(late.harness, prepareShellExecution);

const createAgentServices = (
  {
    config,
    owner,
    turnParts,
    mcpClients = createMemoryMcpClientRows(),
  }: Pick<ApplicationOptions, 'config' | 'owner' | 'turnParts' | 'mcpClients'>,
  late: Pick<LateServices, 'engine' | 'harness'>,
  readSettings: ReadSettings,
  lifecycle: Lifecycle,
) => {
  const access = createMcpAccess(mcpClients, (tokens) =>
    visorTools({
      gate: createMcpGate({ harness: late.harness, turn: (chat) => antigravity.turn(chat) }),
      chatFor: createMcpChats({ ...late, clients: tokens.clients, owner }),
    }),
  );

  const antigravity = createAntigravity({
    url: `http://127.0.0.1:${config.port}`,
    readOnly: chatReadOnly(readSettings),
    tokens: access.tokens,
    ...(turnParts ? { parts: turnParts } : {}),
  });

  lifecycle.closes(() => access.mcp.close());
  lifecycle.closes(() => antigravity.close());

  return {
    agentMcp: access.mcp,
    mcpTokens: access.tokens,
    endRemovedMcpClients: access.endRemovedClients,
    antigravity,
    compactions: createManualCompactions(late.harness),
    runStats: createRunStats(errorReporter),
  };
};

const createCaching = ({ promptCache, summarizeEarly }: SettingsValues) => ({
  promptCache: createPromptCache(promptCache),
  earlySummaries: createEarlySummaries(summarizeEarly),
});

type OpenedWith = {
  options: ApplicationOptions;
  lifecycle: Lifecycle;
  readSettings: ReadSettings;
  modelState: ApplicationModelState;
  late: LateServices;
  modelsInVm: ModelsInVm | undefined;
};

const calendarsOf = (
  options: ApplicationOptions,
  late: LateServices,
  local: ReturnType<typeof createLocalServices>,
  readSettings: ReadSettings,
) =>
  createCalendarServices({
    late,
    owner: options.owner,
    now: options.now,
    home: local.homeClient,
    googleConfig: local.googleConfig,
    googleCalendar: local.googleCalendar,
    readSettings,
    piEvents: createCalendarActions({ ...late, owner: options.owner }),
  });

const connectServices = async (options: ApplicationOptions, readSettings: ReadSettings) => {
  const jiraLogins = await openJiraLogins({
    row: options.secrets('jira'),
    connect: options.integrationCommands?.jiraRest,
    cliLogin: readCliLogin,
  });

  return { jiraLogins, integrations: createIntegrations(options, readSettings, jiraLogins.rest) };
};

const prepareServices = async ({
  options,
  lifecycle,
  readSettings,
  modelState,
  late,
  modelsInVm,
}: OpenedWith) => {
  const local = createLocalServices(options, late, lifecycle);
  const sandbox = prepareSandbox(options.config);

  const { jiraLogins, integrations } = await connectServices(options, readSettings);

  const calendars = calendarsOf(options, late, local, readSettings);

  const background = createBackgroundTasks({
    options,
    readSettings,
    integrations,
    modelState,
    local,
    late,
    calendarSources: calendars.calendarSources,
    confinement: sandbox.confinement,
    modelsInVm,
  });

  const fast = createFastMode();
  const sendNow = createSendNow(late.harness);
  const agent = createAgentServices(options, late, readSettings, lifecycle);
  const shellTask = createOwnerShell(late);

  const tools = await timeStartupAsync('tools', () =>
    createToolRegistry(
      {
        lifecycle,
        vm: vmHere(),
        modelsInVm,
        ...local,
        ...background,
        ...sandbox,
        config: options.config,
        readSettings,
        shellTask,
        sendNow,
        fast,
        ...agent,
        workspaces: late.workspaces,
        engine: late.engine,
        projectDirectories: readProjectDirectories(late),
        projectVm: (project) => projectVmOf(late.harness(), late.root(), late.context, project),
        connectedTabs: late.connectedTabs,
        windowPanes: late.windowPanes,
        deviceScreens: late.deviceScreens,
        home: { client: local.homeClient },
        jira: () => requireJiraView(integrations.jiraView()),
        ownerPlanning: ownerPlanning(late, options, background.crons, calendars.calendarSources),
        discordConnected: () => late.discord().status()?.connected === true,
        relayedPanes: createRelayedPanes({ link: late.link }),
      },
      options,
    ),
  );

  return {
    ...createCaching(await readSettings()),
    ...local,
    ...background,
    ...calendars,
    integrations,
    jiraLogins,
    sandbox,
    fast,
    ...agent,
    sendNow,
    tools,
    shellTask,
  };
};

type PreparedServices = Awaited<ReturnType<typeof prepareServices>>;

const setUpProfile: ProfileSetup = async (tx, root) => {
  await startNoticeTracking(tx, root);
  await createArchive(tx, root);
};

const openRuntime = async (
  { options, lifecycle, readSettings, modelState, late }: OpenedWith,
  services: PreparedServices,
) => {
  const { config } = options;
  const models = harnessModels(modelState, services.fast, services.sandbox.nativeTools);

  const { harness, root } = await timeStartupAsync('Pi Durable', async () =>
    openHarness(
      await openStorage(config, options.storage),
      models,
      services.tools.registry,
      {
        cacheRetention: services.promptCache.retention,
        compaction: () =>
          compactionSettings(modelState.runtimeModels, services.earlySummaries.on()),
      },
      {
        setUp: setUpProfile,
        now: options.now,
        runStats: services.runStats,
        shell: options.chatShell,
      },
    ),
  );

  lifecycle.closesAfterServices(() => services.insideVm?.asks.end());
  lifecycle.closesAfterServices(() => harness.close(context));

  await sweepRemovedChats(harness, root, options.removedHistory);

  const { workspaces, engine } = createWorkflow({
    ...late,
    config,
    readSettings,
    modelState,
    modelAvailability: services.modelAvailability,
    managedCli: options.managedCli,
    vms: vmsOf({ options }),
    makeChange:
      options.makeChange ??
      ((change) => makeJiraChange(requireJiraView(services.integrations.jiraView()), change)),
    sendNow: services.sendNow,
    compactions: services.compactions,
    scopes: createChatScopes(services.tools.extensions),
    stageCouncil: services.council.stageCouncil,
    releaseRemote: (origin, runs, remove) =>
      releaseRemote(peersOf(services.instanceRoute), origin, runs, remove),
  });

  lifecycle.closes(() => workspaces.close());

  const createTicket = createTicketAdmission({
    ...late,
    engine,
    harness,
    root,
    readSettings,
    owner: options.owner,
  });

  return { harness, root, workspaces, engine, createTicket };
};

type Runtime = Awaited<ReturnType<typeof openRuntime>>;

const openConnectors = (
  runtime: Runtime,
  { options, lifecycle, readSettings, modelState, late }: OpenedWith,
  services: PreparedServices,
) => {
  const { engine } = runtime;

  const discord = openDiscord({
    ...late,
    readSettings,
    profileAgents: profilePaths(options.config.database).agents,
    owner: options.owner,
    gateway: options.discordGateway,
    secrets: services.secrets,
    replyTask: services.discordReplyTask,
    readTurn: services.readChatTurn,
    speech: services.speech,
    linkAdmittedChat: services.planningActions.linkAdmittedChat,
    agent: services.unattendedAgent,
  });

  lifecycle.closes(() => discord.close());

  const homeAssistant = openHomeAssistant({
    ...late,
    engine,
    modelState,
    agent: services.unattendedAgent,
    config: services.homeConfig,
    client: services.homeClient,
    readTurn: services.readChatTurn,
    owner: options.owner,
    lanAddress: options.lanAddress,
    changed: services.calendarSources.clear,
    appearance: options.settings.appearance,
    live: options.homeAssistantLive,
  });

  lifecycle.closes(() => homeAssistant.close());

  const heartbeat = createHeartbeatService({
    ...late,
    task: services.heartbeatTask,
    checkModel: (model) => requireAgentSettings(modelState, model),
    owner: options.owner,
    now: options.now ?? Date.now,
  });

  const memoryReview = createMemoryReviewService({
    ...late,
    task: services.memoryReviewTask,
    checkModel: (model) => requireAgentSettings(modelState, model),
    owner: options.owner,
    now: options.now ?? Date.now,
  });

  const vault = createVaultService({ config: services.vaultConfig, vault: services.vault });
  const google = openGoogle(services.googleConfig, services.google, services.calendarSources.clear);

  return { discord, homeAssistant, heartbeat, memoryReview, vault, google };
};

const setUpChats = (
  config: ApplicationOptions['config'],
  runtime: Runtime,
  services: PreparedServices,
) =>
  timeStartupAsync('chat setup', async () => {
    await ensureJiraWatcher(config, runtime.harness, runtime.root, services.jiraWatcher);
    await relinkGeneralChats(runtime.harness, runtime.root, profilePaths(config.database).chats);

    // oxlint-disable-next-line visor/comments -- the pins, snoozes, links and settings that keep a VM's chats are on the computer that made it
    if (!vmFolder()) {
      await ensureChatPruner(runtime.harness, runtime.root, services.chatPruner);
    }
  });

const createReleases = (
  { config, settings, releases, backendRestart }: ApplicationOptions,
  link: () => LinkView,
) => {
  const latestHeard = createLatestHeard(
    profilePaths(config.database).latestRelease,
    releases?.download,
  );

  const updater =
    releases && backendRestart
      ? createUpdater({
          version: releases.version,
          installed: releases.installed,
          restart: backendRestart,
          findLatest: latestHeard.ask,
          failed: releases.failedUpdate,
        })
      : undefined;

  const newRelease = createReleaseCheck(settings, releases, () => offeredUpdate(updater, link()));

  return { latestHeard, updater, newRelease };
};

const openApplicationCore = async (
  options: ApplicationOptions,
  lateServices: ReturnType<typeof createLateServices>,
  lifecycle: Lifecycle,
) => {
  const { config, settings } = options;
  const readSettings = async () => (await settings.read()).settings;

  const modelsInVm = vmFolder() ? createModelsInVm(profilePaths(config.database).root) : undefined;

  if (modelsInVm) lifecycle.closesAfterServices(() => modelsInVm.calls.close());

  const modelState = createApplicationModelState(
    config,
    { ...modelsInVm?.modelOptions, ...options.modelOptions },
    readSettings,
    options.modelsAfter,
  );

  const { opened, late } = lateServices;

  const openedWith: OpenedWith = { options, lifecycle, readSettings, modelState, late, modelsInVm };
  const errorReports = createErrorReports(settings);

  lifecycle.closes(() => errorReports.close());

  const { latestHeard, updater, newRelease } = createReleases(options, () => late.link().view());

  lifecycle.closes(() => newRelease.close());

  const services = await timeStartupAsync('services', () => prepareServices(openedWith));

  const runtime = await openRuntime(openedWith, services);

  opened.runtime = runtime;

  const browser = createBrowserActions({
    ...runtime,
    tools: services.tools,
    listDevServers: options.devServers,
    suggestions: options.browserSuggestions,
    searchEngine: async () => searchEngineOf((await readSettings()).searchEngine),
    favorites: async () => (await readSettings()).browserFavorites ?? [],
  });

  const uploads = createUploads(profilePaths(config.database).uploads);

  const usageHistory = createUsageHistory({
    ...late,
    kept: options.keptUsage ?? createMemoryKeptUsageRows(),
    projects: readNamedProjects(late),
    models: () => modelState.availableModels(),
    knownModel: async () => {
      await modelState.whenLoaded();

      return (provider, modelId) => modelState.models.getModel(provider, modelId);
    },
    ...(options.now ? { now: options.now } : {}),
  });

  const removeChat = createChatRemoval({
    ...runtime,
    config,
    uploads,
    stopBrowser: browser.stopBrowser,
    stopAgent: services.antigravity.closeChat,
    keepUsage: usageHistory.keep,
    history: options.removedHistory,
  });

  opened.removeChat = removeChat;

  await setUpChats(config, runtime, services);

  const connectors = openConnectors(runtime, openedWith, services);

  opened.discord = connectors.discord;

  return {
    ...openedWith,
    config,
    ...services,
    ...runtime,
    ...connectors,
    browser,
    uploads,
    removeChat,
    usageHistory,
    settings,
    errorReports,
    newRelease,
    updater,
    latestHeard,
    listClaudeModels:
      services.insideVm || options.modelOptions?.createRuntime
        ? async () => {}
        : createClaudeModels(modelState),
  };
};

type ApplicationCore = Awaited<ReturnType<typeof openApplicationCore>>;

const createSharingParts = (
  core: ApplicationCore,
  link: ReturnType<typeof createApplicationLink>,
) =>
  createSharingService({
    row: core.secrets('sharing'),
    certificates: core.secrets('sharing-tls'),
    control: core.options.sharing,
    tools: core.options.mdnsTools,
    security: core.options.keychain,
    root: profilePaths(core.options.config.database).root,
    own: async () => {
      const settings = await core.readSettings();

      return {
        name: settings.instanceName,
        color: settings.instanceColor,
        icon: settings.instanceIcon,
      };
    },
    ...linkForSharing(link),
  });

const createPairingParts = (
  core: ApplicationCore,
  link: ReturnType<typeof createApplicationLink>,
  shared: SharingService,
  announce: ReturnType<typeof createPushService>['announce'],
) =>
  createPairing({
    self: pairingSelf(link, shared),
    own: async () => linkIdentity(await core.readSettings()),
    holder: async () => link.groupAuthority()?.holder,
    found: shared.found,
    link,
    adoptGroup: shared.adoptGroup,
    notify: announce,
  });

const quietChats = async (core: ApplicationCore) =>
  new Set([...(await core.discord.chats()), ...(await core.homeAssistant.spokenChats())]);

const resolveApnsRelayUrl = (configured?: string) =>
  (configured ?? process.env.VISOR_APNS_RELAY_URL ?? DEFAULT_APNS_RELAY_URL).trim() || undefined;

type NowParts = {
  view: () => LinkView;
  dashboard: () => Promise<Dashboard>;
  dismissals: Pick<ReturnType<typeof createDismissalSync>, 'nowFields'>;
  activities: (dashboard: Dashboard) => Promise<ReadonlyMap<string, LinkedActivity>>;
};

const nowItemsOf = (core: ApplicationCore, parts: NowParts) => async () => {
  const { vms } = core.late.vmVisors().linked;

  void vms.load();

  const view = parts.view();
  const self = view.linked ? view.members.find((member) => member.url === view.self) : undefined;

  const [current, needs, fields, commands] = await Promise.all([
    parts.dashboard(),
    Promise.resolve()
      .then(() => core.late.needs().shared())
      .catch((error: unknown) => {
        logger.warning('Couldn’t read the Needs you rows to share: {error}', { error });

        return undefined;
      }),
    parts.dismissals.nowFields(),
    core.orchestration.peerRuns.commands(),
  ]);

  return {
    ...linkedItems(
      current,
      self,
      await parts.activities(current),
      await runsInVms(current, core.orchestration.actions.readSplit),
    ),
    ...needs,
    ...fields,
    commands: commands.length,
    standings: standingsIn(current, commands),
    ...(vms.last().length ? { vms: [...vms.last()] } : {}),
  };
};

const createInstancePush = (
  core: ApplicationCore,
  link: ReturnType<typeof createApplicationLink>,
  dashboard: () => Promise<Dashboard>,
  commits: { settled: number },
  agentPanes: AgentPanes,
) =>
  createPushService({
    row: core.secrets(PUSH_ROW),
    dashboard,
    commits: () => commits.settled,
    quietChats: () => quietChats(core),
    agentPanes: agentPanes.list,
    needs: () => core.late.needs().read(),
    externalCalendars: core.calendarSources.external,
    instances: async () => (await core.readSettings()).instances ?? [],
    link: {
      forward: link.forward,
      forwardNotice: link.forwardNotice,
      held: link.heldReminders,
      askLeader: link.askLeader,
      now: link.linkedNow,
      desks: link.linkedDesks,
      desktops: link.tellDesktops,
      clearElsewhere: link.clearElsewhere,
      self: link.self,
    },
    ...(core.options.desk ? { desk: core.options.desk } : {}),
    apnsRelayUrl: resolveApnsRelayUrl(core.options.apnsRelayUrl),
  });

const linkedDismissals = (late: LateServices) =>
  createDismissalSync(noticeDismissals(late), {
    self: () => {
      const view = late.link().view();

      return view.linked ? view.self : undefined;
    },
    members: otherMembers(late.link),
    send: (url, trade) => late.link().tradeDismissals(url, trade),
  });

const linkedInstanceStatus = (
  core: ApplicationCore,
  link: ReturnType<typeof createApplicationLink>,
) => createInstanceStatus(async () => (await core.readSettings()).instances ?? [], link.peerFetch);

const createInstanceServices = (
  core: ApplicationCore,
  dashboard: Pick<ReturnType<typeof createDashboardReader>, 'shared'>,
  commits: CommitCounts,
  snapshot: (key: string) => Promise<{ messages: readonly Message[] }>,
  agentPanes: AgentPanes,
) => {
  const later: { sharing?: SharingService } = {};
  const dismissals = linkedDismissals(core.late);

  const allowed = createAllowedPlaces({
    settings: core.settings,
    here: () => core.late.vmVisors().linked.vms.last(),
    changed: () => link.vmsChanged(),
  });

  const link = createApplicationLink({
    row: core.secrets('link'),
    authority: async () => later.sharing?.issuingAuthority(),
    holdAuthority: async () => later.sharing?.holdAuthority(),
    host: async () => later.sharing?.hostname(),
    about: async () => ({
      ...(startupBuild() ? { build: startupBuild() } : {}),
      ...(later.sharing ? { sharing: await later.sharing.describe() } : {}),
    }),
    ...core.late,
    folder: profilePaths(core.config.database).root,
    settings: core.settings,
    profile: core.options.linkedProfile,
    fetch: core.options.linkFetch,
    backendRestart: core.options.backendRestart,
    updater: core.updater,
    nowItems: nowItemsOf(core, {
      view: () => link.view(),
      dashboard: dashboard.shared.read,
      dismissals,
      activities: (current) => push.linkedActivities(current),
    }),
    heardNow: (url, answer) => void dismissals.heard(url, answer),
    vms: () => core.late.vmVisors().linked.vms.last(),
    loadVms: () => core.late.vmVisors().linked.vms.load(),
    ...(core.insideVm ? {} : { forVms: allowed.forVms }),
    given: core.insideVm?.given.list,
    frameChat: (key) =>
      readFrameChat(
        {
          dashboard: dashboard.shared.read,
          messages: async (chat) => (await snapshot(chat)).messages,
          instances: () => mentionInstances(link.view()),
        },
        Date.now(),
        key,
      ),
    records: createLinkedRecords({
      ...core.late,
      owner: core.options.owner,
      onMoved: followMovedEvents(core.crons, 'keep'),
    }),
    onLinked: (next) => {
      core.tools.applyLink(next);
      offerVms();
    },
  });

  const offerVms = () => {
    core.tools.applyVms(link.view().vms !== undefined);
    core.late.vmVisors().placesChanged();
  };

  core.lifecycle.closes(() => link.close());
  link.watchVms(offerVms);

  allowed.load().catch((error: unknown) => {
    logger.warning('Couldn’t read whether VMs can use other instances: {error}', { error });
  });

  const push = createInstancePush(core, link, dashboard.shared.read, commits, agentPanes);

  core.lifecycle.closes(() => push.close());

  const instanceStatus = linkedInstanceStatus(core, link);

  core.lifecycle.closes(() => instanceStatus.close());

  const shared = createSharingParts(core, link);

  core.lifecycle.closes(() => shared.close());

  later.sharing = shared;

  const pairing = createPairingParts(core, link, shared, push.announce);

  return { link, push, instanceStatus, sharing: shared, pairing, dismissals };
};

const ownerDirectoryRules = (options: ApplicationOptions) => () => ({
  home: options.home ?? homeDirectory(),
  profile: profilePaths(options.config.database).root,
  within: options.confineTo,
});

const sitesOf = (
  core: ApplicationCore,
  conversations: () => Promise<Pick<Dashboard, 'tickets' | 'chats'>>,
  projects: ReturnType<typeof projectsOf>,
) =>
  createSites({
    devServers: core.browser.devServers,
    conversations,
    projects: async () => (await projects.readProjects()).map(({ path }) => path),
    origin: core.config.origin,
    lan: () => core.options.siteHost?.(),
    serviceKinds: createServiceKinds((repo, signal) =>
      core.workspaces.listServices(repo, withAbortSignal(signal, BACKGROUND_CONTEXT)),
    ),
  });

const createExternalSurfaces = (
  core: ApplicationCore,
  opened: Partial<LateParts>,
  board: {
    conversations: () => Promise<Pick<Dashboard, 'tickets' | 'chats'>>;
    projects: ReturnType<typeof projectsOf>;
  },
  instances: ReturnType<typeof createInstanceServices>,
) => {
  const browserExtension = createBrowserExtension({
    origin: core.config.origin,
    row: core.secrets('browser-extension'),
    settings: core.readSettings,
    conversations: board.conversations,
    instanceStatus: instances.instanceStatus.all,
    link: instances.link,
  });

  core.lifecycle.closes(() => browserExtension.close());
  opened.connectedTabs = browserExtension.control;

  const lentPanes = createLentPanes({
    desktop: core.tools.desktopBrowsers,
    origin: core.config.origin,
    readSettings: core.readSettings,
    link: instances.link,
  });

  const homepage = createHomepageService({
    row: core.secrets('homepage'),
    items: async () => conversationsOf(await board.conversations()),
    started: () => readBoardItems(core.harness, core.root),
  });

  const devices = core.options.devices ?? createDevices();

  core.lifecycle.closes(() => devices.close());
  opened.deviceScreens = createDeviceScreens(devices);

  const sites = sitesOf(core, board.conversations, board.projects);

  core.lifecycle.closes(() => sites.close());

  return {
    browserExtension,
    lentPanes,
    homepage,
    devices,
    sites,
  };
};

const createDeveloperServices = (
  core: ApplicationCore,
  projects: ReturnType<typeof createProfileProjects>,
  usage: ReturnType<typeof createUsageReader>,
) => {
  const terminals = core.options.terminals ?? createTerminals();
  const rex = createRexBridge(rexSocket(process.env, homeDirectory()));
  const lspSessions = createLspSessions();

  core.lifecycle.closes(() => terminals.closeAll());
  core.lifecycle.closes(() => rex.close());
  core.lifecycle.closes(() => lspSessions.closeAll());

  const copilot = createCopilotServer({
    folder: profilePaths(core.options.config.database).copilotServer,
  });

  return {
    terminals,
    agents: createAgentLauncher({
      projects: async () => (await projects.readProjects()).map(({ path }) => path),
      directoryOf: terminals.folder,
    }),
    rex,
    terminalChat: createTerminalChatService({
      models: {
        piModels: async () =>
          (await core.modelState.availableModels()).map((model) => ({
            id: `${model.provider}/${model.id}`,
            label: model.name || model.id,
            contextWindow: model.contextWindow,
          })),
      },
      providerUsage: usage.read,
    }),
    lspSessions,
    copilot,
    languageServer:
      core.options.languageServer ??
      ((language: string) => languageServer(language, copilot.binary)),
  };
};

const ticketLinksOf = ({ late, harness, engine, jiraLogins }: ApplicationCore) =>
  createTicketLinks({
    ...late,
    harness,
    jiraSite: jiraLogins.site,
    resolveOwner: async (key) => (await engine.conversationFor(key)).id,
  });

const projectsOf = (core: ApplicationCore) =>
  createProjectActionsView(
    createProfileProjects({
      ...core.late,
      removeChat: async (key) => {
        await core.removeChat(key);
      },
      directoryRules: ownerDirectoryRules(core.options),
    }),
  );

const vmFor = async (
  { runsIn, vmOf }: Pick<VmVisors, 'runsIn' | 'vmOf'>,
  { vm, sideOf, ...place }: NewChatInput,
) => {
  const parents = sideOf && (await vmOf(sideOf));

  if (parents) return parents;

  return vm === undefined ? runsIn.usual(place) : vm;
};

const forHostOf = (
  {
    insideVm,
    modelsInVm,
    config,
    cronRunChats,
    givenMemory,
    orchestration,
    ...core
  }: ApplicationCore,
  startChat: ForHost['startChat'],
): ForHost | undefined =>
  givenMemory &&
  modelsInVm &&
  insideVm && {
    startChat,
    admitTicket: createTicketAdmitter(core.late),
    takeProjectFiles: createProjectFilesInVm({ ...core, config }),
    peerRuns: orchestration.peerRuns,
    asks: insideVm.asks,
    places: insideVm.given,
    reportFor: core.linkedChats.reportFor,
    carryOn: core.carryOnLinked,
    runs: cronRunChats,
    keepModels: (given) => modelsInVm.keep(given, core.modelState.reload),
    modelCalls: modelsInVm.calls,
    keepSubagents: (given) => keepGivenDefinitions(profilePaths(config.database).agents, given),
    keepCouncils: (given) => keepGivenDefinitions(profilePaths(config.database).councils, given),
    memory: givenMemory,
  };

const directoriesInUse = async ({ harness, root }: ApplicationCore) =>
  (await readBoardItems(harness, root)).flatMap(({ workspace, repository }) => [
    ...(workspace ? [workspace] : []),
    ...(repository ? [repository] : []),
  ]);

type VmVisorsOptions = {
  core: ApplicationCore;
  projects: ReturnType<typeof projectsOf>;
  usage: ReturnType<typeof createUsageReader>;
  changed: () => void;
  vmsChanged: () => void;
};

const vmsOf = ({ options }: { options: ApplicationOptions }) =>
  vmFolder() ? async () => [] : (options.vmVisors?.vms ?? options.vms?.list ?? listVms);

const vmVisorsOf = ({ core, projects, usage, changed, vmsChanged }: VmVisorsOptions) => {
  const skipHooks = createHookSkipping(
    core.late,
    vmsOf(core),
    profilePaths(core.options.config.database).pushPasses,
  );

  const grants = createTicketGrants(core.late);

  return createVmVisors({
    ...core.options.vmVisors,
    vms: vmsOf(core),
    profile: profilePaths(core.options.config.database).root,
    usage: usage.read,
    modelCalls: {
      models: guardStalls(core.modelState.runtimeModels),
      offered: (model) => offeredModel(core.modelState, model),
      count: core.usageHistory.countInVm,
    },
    ownKeys: () => readBoardKeys(core.harness, core.root),
    capabilities: core.integrations.cliCapabilities,
    owner: {
      models: {
        given: () => modelsToGive(core.modelState),
        refused: (model) => refusedForVm(core.modelState, model),
        requireRunnable: (model) => requireModelForVm(core.modelState, model),
        usual: () => core.modelState.initialAgentSettings(),
        watch: core.modelState.watch,
      },
      settings: core.settings,
      subagents: () => definitionsToGive(subagentFilesOf(core, projects)),
      councils: () => definitionsToGive(councilFilesOf(core, projects)),
      memory: createMemoryGiving({ ...core.late, files: core.memoryFiles }),
    },
    uploads: core.uploads,
    linkPlanning: async (source, key, owner) => {
      const link = core.planningActions.linkAdmittedChat(source, owner);

      await core.root.commit((tx) => link(tx, key), context);
    },
    planningText: async ({ kind, id }, owner) => {
      const linked = kind === 'todo' ? { todoIds: [id] } : { eventIds: [id] };
      const resolved = await core.planning.resolveCron(linked, owner, {});

      if (resolved.status === 'skip') throw new RequestError('invalid-request', resolved.reason);

      return linkedSourceNote(resolved.text);
    },
    projects: projects.readProjects,
    ports: async () => (await core.readSettings()).managedPortRange,
    usedHere: () => directoriesInUse(core),
    leaveProjects: (vm) => leaveVm(core.late, vm),
    passed: core.vmRuns,
    outside: core.vmOutside,
    tickets: { grants, work: createTicketWork(core, grants), readSettings: core.readSettings },
    projectFiles: createProjectFiles(core),
    addWorktree: async (project, input) =>
      addVmWorktree(
        project,
        await worktreeDirectoryOf(core.harness, core.root, context, project),
        input,
      ),
    changed,
    vmsChanged: () => {
      vmsChanged();
      skipHooks();
    },
  });
};

const createApplicationParts = (core: ApplicationCore, opened: Partial<LateParts>) => {
  const { harness, options, late, lifecycle } = core;
  const usage = createUsageReader(core.config, options.modelOptions);

  lifecycle.closes(() => usage.close());

  const projects = projectsOf(core);
  const commits = countCommits(harness);

  lifecycle.closes(() => commits.stop());

  commits.watch((touched) => {
    opened.link?.sharedChanged();

    if (touched?.has(core.root.id)) void opened.link?.trade();
  });

  const views = createConversationViews(core, usage, commits.counts);

  const vmVisors = vmVisorsOf({
    core,
    projects,
    usage,
    changed: commits.settle,
    vmsChanged: () => opened.link?.vmsChanged(),
  });

  lifecycle.closes(() => vmVisors.close());
  opened.vmVisors = vmVisors;

  core.vmRuns.resume().catch((error: unknown) => {
    logger.warning('Couldn’t read the runs passed into VMs: {error}', { error });
  });

  const dashboardReader = createDashboardReader(core, projects, commits.counts, vmVisors, () => ({
    follows: Boolean(late.link().forward()),
    held: late.link().heldReminders(),
  }));

  const dashboardConversations = dashboardReader.conversations;

  const conversationKeys = async () =>
    new Set([...(await readBoardKeys(harness, core.root)), ...(await vmVisors.keys())]);

  const archivedReuse = conversationCache<Ticket>(commits.counts);

  const agentPanes = createAgentPanes();

  const instances = createInstanceServices(
    core,
    dashboardReader,
    commits.counts,
    views.snapshot,
    agentPanes,
  );

  opened.link = instances.link;

  const surfaces = createExternalSurfaces(
    core,
    opened,
    { conversations: dashboardConversations, projects },
    instances,
  );

  const developer = createDeveloperServices(core, projects, usage);

  const rexNotifications = createRexNotifier({
    rex: developer.rex,
    terminalChat: developer.terminalChat,
    announce: instances.push.announce,
    isViewing: instances.push.viewing,
    agents: agentPanes,
  });

  lifecycle.closes(() => rexNotifications.close());

  return {
    usage,
    browser: core.browser,
    ...developer,
    rexNotifications,
    agentPanes,
    projects,
    views,
    commits,
    dashboard: dashboardReader.read,
    sharedDashboard: dashboardReader.shared,
    dashboardConversations,
    conversationKeys,
    archivedReuse,
    vmVisors,
    ...instances,
    ...surfaces,
  };
};

type ApplicationParts = ReturnType<typeof createApplicationParts>;

const subagentFilesOf = (
  core: ApplicationCore,
  { readProjects }: Pick<ReturnType<typeof projectsOf>, 'readProjects'>,
) =>
  createSubagentFiles({
    settings: core.readSettings,
    profileAgents: profilePaths(core.config.database).agents,
    projects: async () => (await readProjects()).map(({ path }) => path),
  });

const councilFilesOf = (
  core: ApplicationCore,
  { readProjects }: Pick<ReturnType<typeof projectsOf>, 'readProjects'>,
) =>
  createCouncilFiles({
    folders: core.council.folders,
    projects: async () => (await readProjects()).map(({ path }) => path),
  });

const archivedOf = (core: ApplicationCore, parts: ApplicationParts) => (query: ArchivedQuery) =>
  readArchivedPage(
    {
      ...core.late,
      workflows: async () => workflowLookup(await core.readSettings()),
      projects: parts.projects.readProjects,
      reuse: parts.archivedReuse,
      elsewhere: async () => (await parts.vmVisors.listed()).archived,
    },
    query,
  );

const memoryOf = (core: ApplicationCore, parts: ApplicationParts) =>
  createMemoryActions({
    ...core.late,
    files: core.memoryFiles,
    projects: parts.projects.readProjects,
    review: core.memoryReview,
  });

const keptOnDisk = (core: ApplicationCore) => {
  const paths = profilePaths(core.config.database);

  const backups = createBackupService({
    home: core.options.home ?? homeDirectory(),
    profile: paths.root,
    restart: core.options.backendRestart,
    build: startupBuild,
  });

  const storage = createStorageService({
    ...core.late,
    rows: core.options.storageRows,
    paths,
    backups: async () => (await backups.view()).backups,
    removeChat: localTaskActions(core).removeConversation,
  });

  return { backups, storage };
};

const createJiraFeature = (core: ApplicationCore, shutdown: AbortSignal) => {
  const { harness, root } = core;
  const candidates = createJiraCandidateStore(harness, root);

  const jira = {
    createTicket: core.createTicket,
    readAssignedJiraTickets: core.integrations.jiraReader,
    assignedTicketReader: core.integrations.jiraTicketReader,
    beginAssignedRefresh: candidates.begin,
    saveAssignedJiraCandidates: candidates.save,
    forgetAccount: candidates.forgetAccount,
    syncAssigned: () =>
      candidates.sync(
        async (signal) => jira.readAssignedJiraTickets(signal, await jira.readJiraBoard()),
        shutdown,
      ),
    readJiraBoard: () => core.integrations.jiraBoard(),
    findTicket: core.integrations.findTicket,
    boardKeys: async () =>
      new Set([
        ...(await readBoardKeys(harness, root)),
        ...(await core.late.vmVisors().tickets.keys()),
      ]),
  };

  return jira;
};

const panelsOf = (
  core: ApplicationCore,
  parts: ApplicationParts,
  settings: Parameters<typeof createPanels>[3],
  forgetAccount: () => Promise<void>,
) =>
  createPanels(
    core.integrations,
    {
      view: core.jiraLogins.view,
      save: async (input) => {
        await core.jiraLogins.save(input, async ({ account, site }) => {
          if (site) await forgetBoards(settings);

          if (account) await forgetAccount();
        });

        core.integrations.findTicket.forget();
        parts.commits.settle();
      },
    },
    parts.projects.readProjects,
    settings,
  );

const createApplicationReads = (
  core: ApplicationCore,
  parts: ApplicationParts,
  jiraSyncSignal: AbortSignal,
) => {
  const { harness, root } = core;
  const { usage } = parts;
  const models = createModelReads(core, usage);

  const code = createCodeView(core, parts.projects, parts.commits.counts);

  const settings = createSettingsFeature(
    { ...core, sharing: parts.sharing.available },
    code.forget,
    checkProjectSettings(readProjectDirectories(core.late)),
  );

  const jira = createJiraFeature(core, jiraSyncSignal);

  return {
    harness,
    context: core.late,
    ticketLinks: ticketLinksOf(core),
    browserExtension: parts.browserExtension,
    piFork: createPiFork(core),
    root,
    repositoryProvider: core.integrations.repositoryProvider,
    jira,
    dashboard: parts.dashboard,
    sharedDashboard: parts.sharedDashboard,
    dashboardConversations: parts.dashboardConversations,
    archived: archivedOf(core, parts),
    commits: parts.commits.counts,
    watchCommits: parts.commits.watch,
    models,
    usageHistory: core.usageHistory,
    vault: core.vault,
    discord: core.discord,
    google: core.google,
    homeAssistant: core.homeAssistant,
    immich: core.immich,
    beszel: core.beszel,
    heartbeat: core.heartbeat,
    push: parts.push,
    link: parts.link,
    sharing: parts.sharing,
    ...keptOnDisk(core),
    pairing: parts.pairing,
    linkedChats: core.linkedChats,
    remoteChats: core.remoteChats,
    handOffs: core.handOffs,
    split: core.orchestration.actions,
    council: core.council.actions,
    peerRuns: core.orchestration.peerRuns,
    vmDoor: core.vmDoor,
    fromVmDoor: core.fromVmDoor,
    instances: parts.instanceStatus,
    checkInstances: () =>
      checkInstances({
        link: parts.link,
        sharing: parts.sharing,
        build: startupBuild,
        fetch: core.options.linkFetch,
      }),
    homepage: parts.homepage,
    speech: createSpeechActions(core.speech),
    memory: memoryOf(core, parts),
    instructions: core.instructions,
    subagentFiles: subagentFilesOf(core, parts.projects),
    councilFiles: councilFilesOf(core, parts.projects),
    panels: panelsOf(core, parts, settings, jira.forgetAccount),
    deploy: core.integrations.deploy,
    installedTools: core.integrations.installedTools,
    vms: core.options.vms ?? createVms(parts.vmVisors),
    code,
    lspSessions: parts.lspSessions,
    copilot: parts.copilot,
    terminals: parts.terminals,
    agents: parts.agents,
    rex: parts.rex,
    uploads: core.uploads,
    settings,
  };
};

const todoChatStarter = (
  chatOptions: ReturnType<typeof ownerChatOptions>,
  link: AdmissionLink,
  { literal, peer }: { literal: boolean; peer: boolean },
) => {
  const start = createChatStarter({
    ...chatOptions,
    ownerDirectory: undefined,
    linkAdmittedChat: () => link,
    ...(literal ? { literal: true as const } : {}),
  });

  return (input: Parameters<typeof start>[0], owner: OwnerPrincipal) =>
    start(input, owner, peer ? 'agent' : undefined, peer ? { guarded: true } : {});
};

const otherMembers = (link: () => LinkService) => () => {
  const view = link().view();

  return view.linked ? view.members.flatMap(({ url }) => (url === view.self ? [] : [url])) : [];
};

const todoPeers = (core: ApplicationCore, parts: ApplicationParts): TodoPeers => ({
  self: () => {
    const view = parts.link.view();

    return view.linked ? view.self : undefined;
  },
  members: otherMembers(() => parts.link),
  other: (url) => core.late.link().other(url),
  ask: (url, request, ms) => core.late.link().askTodo(url, request, ms),
  identity: repositoryIdentity,
  record: async (id) => {
    const view = parts.link.view();

    if (!view.linked) return undefined;

    return (await todoRecords(core).read(view.self)).find((record) => record.id === id);
  },
  catchUp: async (record) => {
    const view = parts.link.view();

    if (view.linked && view.sync.todos) await todoRecords(core).write([record], view.self);
  },
});

const todoRecords = (core: ApplicationCore) =>
  createLinkedRecords({ ...core.late, owner: core.options.owner }).todos;

const ownerChatOptions = (
  core: ApplicationCore,
  parts: ApplicationParts,
  directoryRules: ReturnType<typeof ownerDirectoryRules>,
) => {
  const { readSettings, options } = core;
  const projectDirectories = readProjectDirectories(core.late);

  return {
    ownerDirectory: (path: string) => checkOwnerDirectory(path, directoryRules()),
    vmFolder: vmFolder(),
    engine: core.late.engine,
    settings: readSettings,
    profileAgents: profilePaths(options.config.database).agents,
    projects: projectDirectories,
    owner: options.owner,
    readFile: core.tools.codeFinders.read,
    handOffs: core.handOffs,
    mentionInstances: () => mentionInstances(parts.link.view()),
    councilMention: core.council.actions.newChat,
    worktrees: async () => [
      ...(await readBoardItems(core.harness, core.root)).flatMap((item) =>
        item.workspace ? [item.workspace] : [],
      ),
      ...(await projectWorktrees(await projectDirectories())),
    ],
    linkPullTicket: createPullTicketLinker({
      engine: core.late.engine,
      readPull: core.integrations.github.readPull,
      findTicket: core.integrations.findTicket,
      context,
    }),
  };
};

const ownerSetupActions = (
  core: ApplicationCore,
  commits: ApplicationParts['commits'],
  agentServers: Readonly<Record<string, () => Promise<void>>>,
) => {
  const { readSettings, options } = core;
  const cliSkills = createCliSkills(core.integrations.cliCapabilities);

  const setup = createSetup(
    readSettings,
    {
      signedIn: (provider) => {
        void core.modelAvailability.clearProvider(provider).catch((error: unknown) => {
          logger.warning("A provider's refused models couldn't be cleared: {error}", { error });
        });

        void agentServers[provider]?.();
        void core.modelState.reload();
      },
      signedOut: async (provider) => {
        await agentServers[provider]?.();
      },
      reloadModels: () => core.modelState.reload(),
      listClaudeModels: core.listClaudeModels,
      cliSkills,
    },
    options.setup,
  );

  return {
    ...setup,
    refresh: async () => {
      await setup.refresh();
      commits.settle();
    },
    capabilities: createCapabilitiesReader(core, setup.bundledSkills),
    setSkillSlashOnly: async (name: string, slashOnly: boolean) =>
      setSkillSlashOnly((await readSettings()).skillsRoot, name, slashOnly),
  };
};

const createApplicationActions = (
  core: ApplicationCore,
  parts: ApplicationParts,
  jira: ReturnType<typeof createJiraFeature>,
) => {
  const agentServers: Readonly<Record<string, () => Promise<void>>> = {
    [antigravityProvider.id]: core.antigravity.close,
  };

  const { readSettings, options } = core;
  const { browser, projects } = parts;
  const localTasks = localTaskActions(core);
  const directoryRules = ownerDirectoryRules(options);
  const chatOptions = ownerChatOptions(core, parts, directoryRules);

  const startChat = createChatStarter({
    ...chatOptions,
    linkAdmittedChat: core.planningActions.linkAdmittedChat,
  });

  return {
    agentMcp: core.agentMcp,
    endRemovedMcpClients: core.endRemovedMcpClients,
    mcpTokens: core.mcpTokens,
    conversations: {
      ...createConversationActions(core),
      ...parts.views,
      ...createFlowActions(core, projects),
    },
    browser,
    sites: parts.sites,
    devices: parts.devices,
    setup: ownerSetupActions(core, parts.commits, agentServers),
    workspaces: createWorkspaceActions(core, parts.views.snapshot),
    localTasks,
    calendar: createCalendarFeature(core),
    todos: {
      ...createTodoActions({ ...core.late, owner: options.owner, now: options.now }),
      ...createTodoStart({
        ...core.late,
        owner: options.owner,
        now: options.now,
        readSettings,
        startChat: (link, how) => todoChatStarter(chatOptions, link, how),
        jira,
        startLocalTask: localTasks.startLocalTask,
        agentFor: (model) => chosenAgentSettings(core.modelState, model),
        peers: todoPeers(core, parts),
      }),
    },
    planning: { ...core.planningActions, readPlanning: core.planning.read },
    projects,
    folders: { rules: directoryRules },
    chats: {
      remove: core.removeChat,
      removableRuns: createRemovableRuns(core.late),
      vmFor: (input: NewChatInput) => vmFor(parts.vmVisors, input),
      createChat: async (...[input, owner, origin, ...rest]: Parameters<typeof startChat>) => {
        const vm = await vmFor(parts.vmVisors, input);

        if (!vm) return startChat({ ...input, vm }, owner, origin, ...rest);

        const agent = input.agent ?? (await agentForVm(core.modelState));

        return parts.vmVisors.start({ ...input, agent, vm }, { owner, origin });
      },
      forHost: forHostOf(core, startChat),
    },
    vmVisors: parts.vmVisors,
    crons: core.crons,
    conversationKeys: parts.conversationKeys,
    pins: createPinContext(core.late, projects.readProjects, parts.conversationKeys),
    sections: createSectionContext(core.late, parts.dashboardConversations, parts.conversationKeys),
    notices: createNoticeContext(core.late, parts.dashboardConversations, parts.dismissals),
  };
};

const checkProjects = async (parts: ReturnType<typeof createApplicationParts>) => {
  await parts.projects.checkStoredProjects().then(
    (refused) => {
      if (refused) {
        logger.warning(
          '{refused} stored projects or worktree directories are refused and unused.',
          {
            refused,
          },
        );
      }
    },
    (error: unknown) => {
      logger.warning("Stored projects couldn't be checked against the directory rules: {error}", {
        error,
      });
    },
  );
};

const startApplicationServices = async (
  options: ApplicationOptions,
  core: ApplicationCore,
  parts: ApplicationParts,
) => {
  await timeStartupAsync('projects', () => checkProjects(parts));

  await skipHooksOfVmTickets(core.late, profilePaths(core.options.config.database).pushPasses);
  void parts.vmVisors.linked.vms.load();

  await timeStartupAsync('link', () => parts.link.start());

  await timeStartupAsync('revive', () =>
    reviveCutOffTasks(core.harness, async () => {
      await core.crons.reviveCrons();
      await core.heartbeat.revive();
      await core.memoryReview.revive();
    }),
  );

  await core.insideVm?.given.load();

  await abandonVoiceWaits(core.late);
  void core.modelState.ready
    .then(() => core.modelsInVm?.had)
    .then(() => holdOldVmWork(core.late))
    .then(() => core.harness.resume())
    .catch((error: unknown) => {
      if (core.lifecycle.isClosing()) {
        logger.debug('Skipped resuming runs because Visor is closing: {error}', { error });
      } else logger.warning('Recovered runs could not resume: {error}', { error });
    });
  void core.modelState.ready.then(core.listClaudeModels);
  void core.discord.start().catch((error: unknown) => {
    logger.warning('Discord could not start: {error}', { error });
  });
  void core.homeAssistant.start();
  void core.vault.start();
  core.beszel.start();
  void parts.push.start().catch((error: unknown) => {
    logger.warning('Push notifications could not start: {error}', { error });
  });
  parts.rexNotifications.start();
};

const openGit = (
  core: ApplicationCore,
  profile: ReturnType<typeof profilePaths>,
  opened: Omit<Parameters<typeof gitDependencies>[0], 'complete'>,
) => {
  const { options } = core;

  const avatars = createAvatars({
    rows: options.gitAvatars?.rows ?? createMemoryAvatarRows(),
    github: core.integrations.githubFetch,
    secret: options.gitAvatars?.secret ?? core.secrets('git-avatars'),
    folder: profile.gitAvatars,
    loadImage: options.gitAvatars?.loadImage,
  });

  return createGit(
    gitDependencies(
      { ...opened, complete: createCommitMessageCompleter(core.modelState, core.readSettings) },
      profile.pushPasses,
      avatars,
      options.trash,
    ),
  );
};

const openWindowPanes = (
  core: ApplicationCore,
  opened: Pick<ReturnType<typeof createApplicationReads>, 'code'> & { sites: Sites },
): WindowPanes => ({
  hosts: createPaneHosts(),
  origin: core.config.origin,
  conversation: async (key) => (await readBoardKeys(core.harness, core.root)).has(key),
  directory: opened.code.allowed,
  file: async (directory, path) =>
    opened.code.file(directory, path).then(
      () => true,
      () => false,
    ),
  sites: async (signal) => (await opened.sites.list(signal)).sites.map(({ id }) => id),
});

const assembleApplication = (
  options: ApplicationOptions,
  core: ApplicationCore,
  parts: ApplicationParts,
  lateOpened: Partial<LateParts>,
) => {
  const { lifecycle } = core;
  const jiraSync = new AbortController();

  lifecycle.closes(() => jiraSync.abort());

  const reads = createApplicationReads(core, parts, jiraSync.signal);

  const opened = {
    ...reads,
    ...createApplicationActions(core, parts, reads.jira),
  };

  const profile = profilePaths(options.config.database);

  const frame = openFrame(opened, {
    secrets: core.secrets,
    lan: () => options.frameLan?.(),
    authorities: () => parts.sharing.frameAuthorities(),
    appDirectory: profile.frameApp,
  });

  lifecycle.closes(() => frame.close());

  const needs = openNeeds(opened, core.integrations.ghInstalled);
  const git = openGit(core, profile, opened);
  const windowPanes = openWindowPanes(core, opened);

  lifecycle.closes(() => windowPanes.hosts.close());

  const browserRelay = createBrowserRelay(core.tools.desktopBrowsers.connect);

  lifecycle.closes(() => browserRelay.close());

  lateOpened.needs = needs;
  lateOpened.windowPanes = windowPanes;

  const shipped = createShippedArchive({
    dashboard: opened.dashboard,
    work: needs.work,
    merged: () => opened.panels.github.readPulls(undefined, 'merged'),
    archive: (reasons) => autoArchive(core.late, reasons),
  });

  lifecycle.closes(() => shipped.close());

  if (!core.insideVm) shipped.start();

  void core.newRelease.start();
  void options.releases?.after
    .then(options.releases.installed.removeReplaced)
    .catch((error: unknown) => {
      logger.warning('The version before this one could not be removed: {error}', { error });
    });

  return {
    ...opened,
    frame,
    lentPanes: parts.lentPanes,
    agentPanes: parts.agentPanes,
    terminalChat: parts.terminalChat,
    languageServer: parts.languageServer,
    localImage: (path: string) => localImage(path, options.confineTo),
    errorReports: core.errorReports,
    newRelease: core.newRelease,
    updates: createGroupUpdate({
      own: core.updater,
      restart: options.backendRestart,
      build: startupBuild(),
      link: parts.link,
      latest: () => newestOf(core.newRelease.latest(), core.latestHeard.recent()),
      findLatest: core.latestHeard.ask,
    }),
    needs,
    git,
    paneHosts: windowPanes.hosts,
    browserRelay,
    background: createBackground(),
    close: lifecycle.close,
  };
};

export const openApplication = async (options: ApplicationOptions) => {
  options.signal?.throwIfAborted();

  const lifecycle = createLifecycle();

  try {
    const lateServices = createLateServices();
    const core = await openApplicationCore(options, lateServices, lifecycle);
    const parts = createApplicationParts(core, lateServices.opened);

    await startApplicationServices(options, core, parts);

    return assembleApplication(options, core, parts, lateServices.opened);
  } catch (error) {
    await lifecycle.close();
    throw error;
  }
};

export type Application = Awaited<ReturnType<typeof openApplication>>;

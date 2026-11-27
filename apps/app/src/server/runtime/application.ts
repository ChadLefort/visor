import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

import { BACKGROUND_CONTEXT, withAbortSignal } from '@earendil-works/chord/context';
import type { ToolRegistration } from '@earendil-works/pi-durable';
import { getLogger } from '@logtape/logtape';
import { hasAntigravityLogin } from '@visor/antigravity/usage';
import { AGENT_MCP_PATH } from '@visor/shared/agent-mcp';
import { ANTIGRAVITY } from '@visor/shared/agent-turn';
import type { ArchivedQuery } from '@visor/shared/archive';
import { conversationsOf, type Dashboard } from '@visor/shared/dashboard';
import { mentionInstances } from '@visor/shared/mentions';
import { DEFAULT_APNS_RELAY_URL } from '@visor/shared/push';
import { type CreateTicket, type Message } from '@visor/shared/types';
import { workflowLookup } from '@visor/shared/workflow-config';

import { createAntigravity } from '@/server/antigravity/antigravity';
import { fitAntigravityChats } from '@/server/antigravity/prepare';
import { antigravityNote, createAntigravityTools } from '@/server/antigravity/tools-link';
import { moveAppearanceToFile } from '@/server/appearance/appearance';
import { createArchive } from '@/server/archive/archive';
import { readArchivedPage } from '@/server/archive/page';
import type { OwnerPrincipal } from '@/server/auth/principal';
import { createAutomaticRunGate } from '@/server/automation/gate';
import { createBackupService } from '@/server/backups/service';
import { openBeszel } from '@/server/beszel/service';
import { createBrowserExtension } from '@/server/browser-extension/service';
import { type ConnectedTabControl } from '@/server/browser-extension/tools';
import { createBrowserActions } from '@/server/browser/actions';
import { createRelayedPanes } from '@/server/browser/relay/client';
import { createLentPanes } from '@/server/browser/relay/host';
import { createCalendarActions } from '@/server/calendar/actions';
import {
  createCalendarFeature,
  createCalendarServices,
  followMovedEvents,
} from '@/server/calendar/runtime';
import { type CalendarSourcesReader } from '@/server/calendar/sources';
import { createChatStarter } from '@/server/chats/actions';
import { createFlowActions } from '@/server/chats/flow';
import { createLinkedChatServices } from '@/server/chats/linked-runtime';
import { createProfileProjects, createProjectActionsView } from '@/server/chats/project-runtime';
import { checkProjectSettings } from '@/server/chats/project-settings';
import { readNamedProjects, readProjectFolders } from '@/server/chats/projects';
import { carryOverProjectsFolder } from '@/server/chats/projects-folder';
import { createChatPruner, movePrunerTask } from '@/server/chats/prune';
import { createPullTicketLinker } from '@/server/chats/pull-ticket';
import { createChatTurnReader } from '@/server/chats/read-turn';
import { type ChatRemoval, createChatRemoval, createRemovableRuns } from '@/server/chats/remove';
import { repositoryIdentity } from '@/server/chats/repository-identity';
import { createChatScopes } from '@/server/chats/scope';
import { ensureChatPruner, relinkGeneralChats } from '@/server/chats/startup';
import { createCopilotServer } from '@/server/code/lsp/copilot';
import { createLspSessions } from '@/server/code/lsp/sessions';
import { createCodeView } from '@/server/code/view';
import { createShellTask } from '@/server/conversation-shell/task';
import { createConversationActions } from '@/server/conversations/actions';
import { readBoardItems } from '@/server/conversations/board-items';
import { createChatSearch } from '@/server/conversations/search';
import { createConversationViews } from '@/server/conversations/view';
import { createCouncils } from '@/server/council/runtime';
import { createScheduledChats } from '@/server/crons/runtime';
import { readBoardKeys } from '@/server/dashboard/board';
import { createDashboardReader } from '@/server/dashboard/view';
import { profilePaths, sharedProfilePaths } from '@/server/database/profile-paths';
import { createDeviceScreens, type DeviceScreens } from '@/server/devices/screens';
import { createDevices } from '@/server/devices/service';
import { createDiscordReplies } from '@/server/discord/replies';
import { openDiscord } from '@/server/discord/runtime';
import { type DiscordService } from '@/server/discord/service';
import { errorReporter } from '@/server/error-reports/reporter';
import { createRunStats } from '@/server/error-reports/run-stats';
import { createErrorReports } from '@/server/error-reports/runtime';
import { checkOwnerFolder } from '@/server/folders/owner-folders';
import { readFrameChat } from '@/server/frame/chat';
import { openFrame } from '@/server/frame/runtime';
import { createMemoryAvatarRows } from '@/server/git/avatar-rows';
import { createAvatars } from '@/server/git/avatars';
import { gitDependencies } from '@/server/git/checkouts';
import { createGit } from '@/server/git/service';
import { readJobLog } from '@/server/github/rest';
import { createGoogleServices, openGoogle } from '@/server/google/runtime';
import { createHeartbeat } from '@/server/heartbeat/runtime';
import { createHeartbeatService } from '@/server/heartbeat/service';
import { createHomeAssistantClient } from '@/server/home-assistant/client';
import { createHomeAssistantConfigStore } from '@/server/home-assistant/config';
import { openHomeAssistant } from '@/server/home-assistant/runtime';
import { abandonVoiceWaits } from '@/server/home-assistant/voice';
import { createHomepageService } from '@/server/homepage/service';
import { openImmich } from '@/server/immich/service';
import { createInstanceStatus } from '@/server/instances/status';
import { createCouncilFiles } from '@/server/instructions/council-files';
import { createInstructions } from '@/server/instructions/instructions';
import { createSubagentFiles } from '@/server/instructions/subagent-files';
import { createIntegrations, createPanels, type Integrations } from '@/server/integrations/runtime';
import { createTicketCiReaders } from '@/server/integrations/ticket-ci';
import { createJiraWatcher, moveJiraWatch } from '@/server/jira/jira';
import {
  createTicketAdmission,
  ensureJiraWatcher,
  type TicketAdmission,
} from '@/server/jira/runtime';
import {
  createApplicationLink,
  linkForSharing,
  linkIdentity,
} from '@/server/link/application-link';
import { linkedItems } from '@/server/link/items';
import { createPairing } from '@/server/link/pairing';
import type { LinkService } from '@/server/link/service';
import { localTaskActions } from '@/server/local-tasks/runtime';
import { createAgentMcp } from '@/server/mcp/agent-mcp';
import { createMcpChats } from '@/server/mcp/chats';
import { createClients } from '@/server/mcp/clients';
import { visorTools } from '@/server/mcp/tools';
import { createMemoryActions } from '@/server/memory/actions';
import { createMemoryFiles } from '@/server/memory/files';
import { createMemoryReview } from '@/server/memory/review/runtime';
import { createMemoryReviewService } from '@/server/memory/review/service';
import { giveProjectChatsMemory } from '@/server/memory/startup';
import { type ApplicationModelState, harnessModels } from '@/server/models/application-models';
import { createCommitMessageCompleter } from '@/server/models/commit-completion';
import { createDiscoveryCredentials } from '@/server/models/discovery-storage';
import { createFastMode } from '@/server/models/fast-mode';
import { createModelAvailability } from '@/server/models/model-availability';
import { createModelReads, createUsageReader } from '@/server/models/runtime';
import { createPromptCache } from '@/server/models/settings/prompt-cache';
import { chosenAgentSettings, requireAgentSettings } from '@/server/models/ticket-agent-settings';
import { createUnattendedAgent } from '@/server/models/unattended-model';
import { openNeeds } from '@/server/needs/runtime';
import type { NeedsService } from '@/server/needs/service';
import { startNoticeTracking } from '@/server/notices/cleared';
import { createNoticeContext } from '@/server/notices/context';
import { createDismissalSync } from '@/server/notices/dismissal-sync';
import { noticeDismissals } from '@/server/notices/need-dismissals';
import { cloneRepository } from '@/server/orchestration/clone';
import { peersOf, releaseRemote } from '@/server/orchestration/remote-runs';
import { createOrchestration } from '@/server/orchestration/runtime';
import { createPiFork } from '@/server/pi-handoff/runtime';
import { createPinContext } from '@/server/pins/context';
import { createLinkedRecords } from '@/server/planning/linked-records';
import { ownerPlanning } from '@/server/planning/owner-tools';
import { createPushService } from '@/server/push/service';
import { projectWorktrees } from '@/server/repositories/worktrees';
import { createRexBridge } from '@/server/rex/bridge';
import { createRexBlockedNotifier } from '@/server/rex/notifications';
import { rexSocket } from '@/server/rex/socket';
import { createToolRegistry } from '@/server/runtime/extensions';
import type { FeatureContext } from '@/server/runtime/feature-context';
import { openHarness, openStorage, type ProfileSetup } from '@/server/runtime/harness';
import { homeDirectory } from '@/server/runtime/home';
import { type ApplicationLifecycle } from '@/server/runtime/lifecycle';
import { type ApplicationOptions } from '@/server/runtime/options';
import { reviveCutOffTasks } from '@/server/runtime/revive';
import { startupBuild, timeStartup, timeStartupAsync } from '@/server/runtime/startup-timing';
import { createNativeToolsGate } from '@/server/sandbox/native-tools';
import { blockedAddresses, profileRules } from '@/server/sandbox/profile';
import { compileSandboxRules } from '@/server/sandbox/rules';
import { findSandbox, withBlocked } from '@/server/sandbox/shell';
import { prepareShellExecution } from '@/server/sandbox/tools';
import { createProfileScripts } from '@/server/scripts/runtime';
import type { ReadSettings } from '@/server/settings/repository';
import { createSettingsFeature, openSettings } from '@/server/settings/runtime';
import { createCapabilitiesReader } from '@/server/setup/capabilities';
import { createSetup } from '@/server/setup/setup';
import { createSharingService, type SharingService } from '@/server/sharing/service';
import { createServiceKinds } from '@/server/sites/service-kinds';
import { createSites } from '@/server/sites/sites';
import { setSkillSlashOnly } from '@/server/skills/catalog';
import { createSpeechActions } from '@/server/speech/actions';
import { readVoice } from '@/server/speech/chosen-voice';
import { createSpeech } from '@/server/speech/speech';
import { createTerminalChatService } from '@/server/terminal-chat/service';
import { createAgentLauncher } from '@/server/terminals/agents';
import { createTerminals } from '@/server/terminals/sessions';
import { createTodoActions } from '@/server/todos/actions';
import type { TodoPeers } from '@/server/todos/peer-start';
import { createTodoStart } from '@/server/todos/start';
import { createUploads } from '@/server/uploads/uploads';
import { createVault } from '@/server/vault/bitwarden';
import { createVaultConfigStore } from '@/server/vault/config';
import { createVaultService } from '@/server/vault/service';
import { type AdmissionLink, type Engine } from '@/server/workflow/engine';
import { createWorkflow } from '@/server/workflow/runtime';
import { createSendNow } from '@/server/workflow/send-now';
import { createWorkspaceActions } from '@/server/workspaces/actions';
import { prepareWorkspaceExecution } from '@/server/workspaces/execution';
import { type Workspaces } from '@/server/workspaces/managed';

import { type CommitCounts, countCommits } from './commits';

const logger = getLogger(['visor', 'runtime', 'application']);

const context = BACKGROUND_CONTEXT;

// What opens after the parts that reach it: tasks and tools register before the Harness opens, and
// the link and connected tabs start after the dashboard and tools that use them.
type LateParts = {
  runtime: Runtime;
  discord: DiscordService;
  removeChat: ChatRemoval;
  link: LinkService;
  connectedTabs: ConnectedTabControl;
  deviceScreens: DeviceScreens;
  needs: NeedsService;
};

const NOT_OPEN: Record<keyof LateParts, string> = {
  runtime: 'The Harness is',
  discord: 'Discord is',
  removeChat: 'Chat removal is',
  link: 'Linked instances are',
  connectedTabs: 'Connected tabs are',
  deviceScreens: 'Devices are',
  needs: 'Needs you is',
};

type LateServices = FeatureContext & {
  engine: () => Engine;
  workspaces: () => Workspaces;
  discord: () => DiscordService;
  createTicket: (input: CreateTicket) => ReturnType<TicketAdmission>;
  /** Removes a chat with its browser pane and Chrome context, as the owner's Remove does. */
  removeChat: ChatRemoval;
  link: () => LinkService;
  connectedTabs: () => ConnectedTabControl;
  deviceScreens: () => DeviceScreens;
  needs: () => NeedsService;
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
    deviceScreens: () => get('deviceScreens'),
    needs: () => get('needs'),
  };

  return { opened, late };
};

const createLocalServices = (options: ApplicationOptions, store: FeatureContext) => {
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

  // Whisper and Piper models live beside the database too, in the profile's voice folder.
  const chosenVoice = () => readVoice(store);

  const speech =
    options.speech?.(chosenVoice) ??
    createSpeech({ folder: profilePaths(config.database).voice, chosenVoice });

  const immich = openImmich({
    row: secrets('immich'),
    folder: profilePaths(config.database).framePhotos,
    ...(options.immichFetch ? { fetch: options.immichFetch } : {}),
  });

  const beszel = openBeszel({
    row: secrets('beszel'),
    ...(options.beszelFetch ? { fetch: options.beszelFetch } : {}),
  });

  const vaultConfig = createVaultConfigStore(secrets('vault'));

  const vault = createVault({
    config: vaultConfig.read,
    folder: profilePaths(config.database).vault,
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
};

// The chats Visor starts beyond the owner's: on a schedule, for and on other linked instances, and
// as the runs of a split.
const createStartedChats = (
  { options, late, readSettings, modelState, local }: BackgroundDependencies,
  agent: ReturnType<typeof createUnattendedAgent>,
  readChatTurn: ReturnType<typeof createChatTurnReader>,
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

  const linked = createLinkedChatServices({ late, modelState }, scheduled.startChat, readChatTurn);

  const orchestration = createOrchestration({
    late,
    modelState,
    readSettings,
    startChat: scheduled.startChat,
    pollMs: options.runPollMs,
    moveWaitMs: options.moveWaitMs,
    ...(options.owner ? { owner: options.owner } : {}),
    folderRules: ownerFolderRules(options),
    clone: options.cloneRepository ?? cloneRepository,
    temp: options.transferFolder ?? tmpdir(),
  });

  return { scheduled, linked, orchestration };
};

type ReviewParts = Parameters<typeof createMemoryReview>;

// The persona and memory files live beside the database, in the profile's own folder, and the
// review checks the memories on its own schedule.
const createMemory = (
  { options, late }: Pick<BackgroundDependencies, 'options' | 'late'>,
  agent: ReviewParts[0]['agent'],
  readTurn: ReviewParts[1],
  gate: ReviewParts[2],
) => {
  const memory = {
    files: createMemoryFiles(profilePaths(options.config.database).memory),
    search: createChatSearch(late.harness, late.root),
    root: () => late.root().id,
  };

  const memoryReviewTask = createMemoryReview(
    { late, files: memory.files, projects: readNamedProjects(late), agent },
    readTurn,
    gate,
  );

  return { memory, memoryReviewTask };
};

type BackgroundMonitorInputs = {
  agent: ReturnType<typeof createUnattendedAgent>;
  readChatTurn: ReturnType<typeof createChatTurnReader>;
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
    engine: late.engine,
    store: late,
  });

  const { memory, memoryReviewTask } = createMemory(dependencies, agent, readChatTurn, gate);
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
    context,
  });

  return {
    discordReplyTask,
    memory,
    memoryReviewTask,
    instructions,
    heartbeatTask,
    chatPruner,
    council: createCouncils({ late, readSettings, modelState, database: options.config.database }),
  };
};

const createBackgroundTasks = (dependencies: BackgroundDependencies) => {
  const { options, late, readSettings, modelState } = dependencies;

  const modelAvailability = createModelAvailability(late);
  const agent = createUnattendedAgent(modelState, modelAvailability);

  // A ticket Jira hands over starts on the default model; when that can't run, the owner hears why.
  const jiraWatcher = createJiraWatcher(
    options.config.jiraIntervalMs,
    async (input) => {
      await agent({ source: 'workflow', label: 'Jira tickets', view: 'models' }, undefined, false);

      return late.createTicket(input);
    },
    dependencies.integrations.jiraReader,
  );

  const readChatTurn = createChatTurnReader(late);

  const gate = createAutomaticRunGate({
    harness: late.harness,
    root: late.root,
    context,
    readSettings,
    now: options.now ?? Date.now,
  });

  const { scheduled, linked, orchestration } = createStartedChats(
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
    ...linked,
    orchestration,
    ...monitors,
  };
};

// Built once: on Linux, finding the sandbox runs bubblewrap.
const prepareSandbox = (config: ApplicationOptions['config']) => {
  const found = findSandbox();

  return {
    // Where each path really is, found once: a link moved later still leaves what it led to covered.
    rules: timeStartup('sandbox rules', () => compileSandboxRules(profileRules(config))),
    sandbox: found ? withBlocked(found, blockedAddresses(config)) : null,
    // Keeps what leaves the sandbox out of its conversations: providers with tools of their own.
    nativeTools: createNativeToolsGate(),
  };
};

// The owner's own shell commands in a chat, which the sandbox holds like the agent's.
const createOwnerShell = (
  options: ApplicationOptions,
  sandbox: ReturnType<typeof prepareSandbox>,
  late: LateServices,
) =>
  createShellTask(
    late.harness,
    prepareShellExecution({
      ...sandbox,
      prepareWorkspace: prepareWorkspaceExecution(options.workspaceExecutable),
    }),
  );

// Visor's tools over MCP, for every harness alike, and the one Antigravity is.
const createAgentServices = (
  { config, owner, turnParts }: Pick<ApplicationOptions, 'config' | 'owner' | 'turnParts'>,
  tools: () => readonly ToolRegistration[],
  late: Pick<LateServices, 'engine' | 'harness'>,
) => {
  const url = `http://127.0.0.1:${config.port}`;
  const clients = createClients();
  const chatFor = createMcpChats({ clients, engine: late.engine, harness: late.harness, owner });

  const antigravityTools = createAntigravityTools({
    configFile: join(homeDirectory(), '.gemini/config/mcp_config.json'),
    endpoint: () => `${url}${AGENT_MCP_PATH}`,
    // Only the app's own profile has a say in Antigravity's config; a backend of a worktree or a
    // test has a profile of its own.
    signedIn: async () =>
      resolve(config.database) === sharedProfilePaths().database &&
      hasAntigravityLogin(createDiscoveryCredentials()),
  });

  // A changed port or a restored backup is put right the next time Visor starts.
  void antigravityTools.sync();

  return {
    agentMcp: createAgentMcp(visorTools(tools, { harness: late.harness, chatFor }), clients),
    antigravityTools,
    antigravity: createAntigravity({ url, ...(turnParts ? { parts: turnParts } : {}) }),
    runStats: createRunStats(errorReporter),
  };
};

const prepareServices = async (
  options: ApplicationOptions,
  readSettings: ReadSettings,
  modelState: ApplicationModelState,
  late: LateServices,
) => {
  const { config } = options;
  const local = createLocalServices(options, late);
  const sandbox = prepareSandbox(config);

  const integrations = createIntegrations(options, readSettings, Boolean(sandbox.sandbox));

  const piEvents = createCalendarActions({ ...late, owner: options.owner });

  const calendars = createCalendarServices({
    late,
    owner: options.owner,
    now: options.now,
    home: local.homeClient,
    googleConfig: local.googleConfig,
    googleCalendar: local.googleCalendar,
    readSettings,
    piEvents,
  });

  const background = createBackgroundTasks({
    options,
    readSettings,
    integrations,
    modelState,
    local,
    late,
    calendarSources: calendars.calendarSources,
  });

  const fast = createFastMode();
  const sendNow = createSendNow(late.harness);
  const registered: { tools: () => readonly ToolRegistration[] } = { tools: () => [] };
  const agent = createAgentServices(options, () => registered.tools(), late);
  const shellTask = createOwnerShell(options, sandbox, late);

  const tools = await timeStartupAsync('tools', () =>
    createToolRegistry(
      {
        ...local,
        ...background,
        ...sandbox,
        config,
        readSettings,
        workspaceExecutable: options.workspaceExecutable,
        shellTask,
        sendNow,
        fast,
        ...agent,
        workspaces: late.workspaces,
        engine: late.engine,
        projectFolders: readProjectFolders(late),
        connectedTabs: late.connectedTabs,
        deviceScreens: late.deviceScreens,
        home: { client: local.homeClient },
        ownerPlanning: ownerPlanning(late, options, piEvents, calendars.calendarSources),
        discordConnected: () => late.discord().status()?.connected === true,
        relayedPanes: createRelayedPanes({ link: late.link }),
      },
      options.desktopBrowsers,
      options.codeFinders,
    ),
  );

  registered.tools = tools.enabledTools;

  const promptCache = createPromptCache((await readSettings()).promptCache);

  return {
    ...local,
    ...background,
    ...calendars,
    integrations,
    sandbox,
    fast,
    ...agent,
    sendNow,
    tools,
    promptCache,
    shellTask,
  };
};

type PreparedServices = Awaited<ReturnType<typeof prepareServices>>;

// Notice tracking starts before recovery resumes, and the archive exists before the first board
// read, so neither read commits it. Older profiles' Jira and pruner tasks move off the board.
const setUpProfile: ProfileSetup = async (tx, root) => {
  await startNoticeTracking(tx, root);
  await createArchive(tx, root);
  await moveJiraWatch(tx, root);
  await movePrunerTask(tx, root);
};

type OpenedWith = {
  options: ApplicationOptions;
  readSettings: ReadSettings;
  modelState: ApplicationModelState;
  late: LateServices;
};

// The Harness and the workflow built on it.
const openRuntime = async (
  { options, readSettings, modelState, late }: OpenedWith,
  services: PreparedServices,
) => {
  const { config } = options;

  const { harness, root } = await timeStartupAsync('Pi Durable', async () =>
    openHarness(
      await openStorage(config, options.storage),
      harnessModels(modelState, services.fast, services.sandbox.nativeTools),
      services.tools.registry,
      services.promptCache.retention,
      { setUp: setUpProfile, now: options.now, runStats: services.runStats },
    ),
  );

  const { workspaces, engine } = createWorkflow({
    ...late,
    config,
    readSettings,
    modelState,
    modelAvailability: services.modelAvailability,
    managedCli: options.managedCli,
    sendNow: services.sendNow,
    scopes: createChatScopes(services.tools.extensions),
    stageCouncil: services.council.stageCouncil,
    releaseRemote: (origin, runs, remove) =>
      releaseRemote(peersOf(late.link), origin, runs, remove),
  });

  const createTicket = createTicketAdmission({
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
  { options, readSettings, modelState, late }: OpenedWith,
  services: PreparedServices,
) => {
  const { engine } = runtime;

  const discord = openDiscord({
    ...late,
    readSettings,
    profileAgents: profilePaths(options.config.database).agents,
    owner: options.owner,
    rules: services.sandbox.rules,
    gateway: options.discordGateway,
    secrets: services.secrets,
    replyTask: services.discordReplyTask,
    readTurn: services.readChatTurn,
    speech: services.speech,
    linkAdmittedChat: services.planningActions.linkAdmittedChat,
    agent: services.unattendedAgent,
  });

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
  });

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

const openApplicationCore = async (
  options: ApplicationOptions,
  lateServices: ReturnType<typeof createLateServices>,
) => {
  const { config } = options;

  const { settings, readSettings, modelState } = await timeStartupAsync('settings', () =>
    openSettings(options),
  );

  const { opened, late } = lateServices;

  const openedWith: OpenedWith = { options, readSettings, modelState, late };
  const errorReports = createErrorReports(settings);

  const services = await timeStartupAsync('services', () =>
    prepareServices(options, readSettings, modelState, late),
  );

  const runtime = await openRuntime(openedWith, services);

  opened.runtime = runtime;

  const browser = createBrowserActions({
    ...runtime,
    tools: services.tools,
    listDevServers: options.devServers,
  });

  const uploads = createUploads(profilePaths(config.database).uploads);

  const removeChat = createChatRemoval({
    ...runtime,
    config,
    uploads,
    stopBrowser: browser.stopBrowser,
    stopAgent: services.antigravity.closeChat,
  });

  opened.removeChat = removeChat;

  await timeStartupAsync('chat setup', async () => {
    await ensureJiraWatcher(config, runtime.harness, runtime.root, services.jiraWatcher);
    await relinkGeneralChats(runtime.harness, runtime.root, profilePaths(config.database).chats);
    await fitAntigravityChats(runtime.harness, runtime.root);
    await giveProjectChatsMemory(
      runtime.harness,
      runtime.root,
      createChatScopes(services.tools.extensions).work,
    );
    await ensureChatPruner(runtime.harness, runtime.root, services.chatPruner);
    await moveAppearanceToFile(late, settings.appearance);
  });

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
    settings,
    errorReports,
  };
};

type ApplicationCore = Awaited<ReturnType<typeof openApplicationCore>>;

// Sharing and linking each need the other: linked instances pin the authority sharing uses, and
// a linked instance keeps its network name and takes the group's certificate.
const createSharingParts = (
  core: ApplicationCore,
  link: ReturnType<typeof createApplicationLink>,
) =>
  createSharingService({
    row: core.secrets('sharing'),
    certificates: core.secrets('sharing-tls'),
    control: core.options.sharing,
    tools: core.options.mdnsTools,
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
    self: async () => {
      const [view, ca] = await Promise.all([shared.view(), shared.issuingAuthority()]);
      const linked = link.view();
      // A linked instance is known to its group by the address it linked with.
      const url = linked.linked ? linked.self : view.url;

      return url && ca && view.certificate === 'visor' ? { url, ca } : undefined;
    },
    own: async () => linkIdentity(await core.readSettings()),
    holder: async () => link.groupAuthority()?.holder,
    found: shared.found,
    link,
    adoptGroup: shared.adoptGroup,
    notify: announce,
  });

const resolveApnsRelayUrl = (configured?: string) =>
  (configured ?? process.env.VISOR_APNS_RELAY_URL ?? DEFAULT_APNS_RELAY_URL).trim() || undefined;

const createInstanceServices = (
  core: ApplicationCore,
  dashboard: () => Promise<Dashboard>,
  commits: CommitCounts,
  snapshot: (key: string) => Promise<{ messages: readonly Message[] }>,
) => {
  // Made once the link is, which it needs.
  const later: { sharing?: SharingService } = {};

  const dismissals = createDismissalSync(noticeDismissals(core.late), {
    self: () => {
      const view = core.late.link().view();

      return view.linked ? view.self : undefined;
    },
    members: otherMembers(core.late.link),
    send: (url, trade) => core.late.link().tradeDismissals(url, trade),
    linked: (headers) => Boolean(core.late.link().caller(headers)),
  });

  const link = createApplicationLink({
    row: core.secrets('link'),
    authority: async () => later.sharing?.issuingAuthority(),
    holdAuthority: async () => later.sharing?.holdAuthority(),
    about: async () => ({
      ...(startupBuild() ? { build: startupBuild() } : {}),
      ...(later.sharing ? { sharing: await later.sharing.describe() } : {}),
    }),
    ...core.late,
    folder: profilePaths(core.config.database).root,
    settings: core.settings,
    profile: core.options.linkedProfile,
    backendRestart: core.options.backendRestart,
    // Its runs here open on this instance, which the asking one knows by its address and name.
    // Its Needs you rows go too, once Needs you is open.
    nowItems: async () => {
      const view = link.view();

      const self = view.linked
        ? view.members.find((member) => member.url === view.self)
        : undefined;

      const [current, needs, fields] = await Promise.all([
        dashboard(),
        Promise.resolve()
          .then(() => core.late.needs().shared())
          .catch(() => undefined),
        dismissals.nowFields(),
      ]);

      return { ...linkedItems(current, self), ...needs, ...fields };
    },
    heardNow: (url, answer) => void dismissals.heard(url, answer),
    // As this instance's own frame would show it, read only.
    frameChat: (key) =>
      readFrameChat(
        {
          dashboard,
          messages: async (chat) => (await snapshot(chat)).messages,
          instances: () => mentionInstances(link.view()),
        },
        Date.now(),
        key,
      ),
    records: createLinkedRecords({
      ...core.late,
      owner: core.options.owner,
      onMoved: followMovedEvents(core.crons),
    }),
    onLinked: core.tools.applyLink,
  });

  const push = createPushService({
    row: core.secrets('push'),
    dashboard,
    commits: () => commits.settled,
    quietChats: () => core.discord.chats(),
    externalCalendars: core.calendarSources.external,
    instances: async () => (await core.readSettings()).instances ?? [],
    link: { forward: link.forward, sender: link.sender, held: link.heldReminders },
    apnsRelayUrl: resolveApnsRelayUrl(core.options.apnsRelayUrl),
  });

  // Linked instances' certificates may come from an authority pinned on linking.
  const instanceStatus = createInstanceStatus(
    async () => (await core.readSettings()).instances ?? [],
    (url, init) => fetch(url, { ...init, ...link.peerTls(url) }),
  );

  const shared = createSharingParts(core, link);

  later.sharing = shared;

  const pairing = createPairingParts(core, link, shared, push.announce);

  return { link, push, instanceStatus, sharing: shared, pairing, dismissals };
};

// What a folder the owner chooses, for a chat or a project, is checked against.
const ownerFolderRules = (options: ApplicationOptions) => () => ({
  home: options.home ?? homeDirectory(),
  profile: profilePaths(options.config.database).root,
});

const sitesOf = (core: ApplicationCore, dashboard: () => Promise<Dashboard>) =>
  createSites({
    devServers: core.browser.devServers,
    dashboard,
    origin: core.config.origin,
    lan: core.options.siteHost,
    serviceKinds: createServiceKinds((repo, signal) =>
      core.workspaces.listServices(repo, withAbortSignal(signal, BACKGROUND_CONTEXT)),
    ),
  });

const createExternalSurfaces = (
  core: ApplicationCore,
  opened: Partial<LateParts>,
  dashboard: () => Promise<Dashboard>,
  instances: ReturnType<typeof createInstanceServices>,
) => {
  const browserExtension = createBrowserExtension({
    origin: core.config.origin,
    row: core.secrets('browser-extension'),
    settings: core.readSettings,
    dashboard,
    instanceStatus: instances.instanceStatus.all,
    link: instances.link,
  });

  opened.connectedTabs = browserExtension.control;

  const lentPanes = createLentPanes({
    endpoint: core.tools.desktopBrowsers.endpoint,
    origin: core.config.origin,
    readSettings: core.readSettings,
    link: instances.link,
  });

  const homepage = createHomepageService({
    row: core.secrets('homepage'),
    items: async () => conversationsOf(await dashboard()),
    started: () => readBoardItems(core.harness, core.root),
  });

  const devices = core.options.devices ?? createDevices();

  opened.deviceScreens = createDeviceScreens(devices);

  return {
    browserExtension,
    lentPanes,
    homepage,
    devices,
    sites: sitesOf(core, dashboard),
  };
};

const createDeveloperServices = (
  core: ApplicationCore,
  projects: ReturnType<typeof createProfileProjects>,
  usage: ReturnType<typeof createUsageReader>,
) => {
  const terminals = createTerminals();

  return {
    terminals,
    agents: createAgentLauncher({
      projects: async () => (await projects.readProjects()).map(({ path }) => path),
      folderOf: terminals.folder,
    }),
    rex: createRexBridge(rexSocket(process.env, homeDirectory())),
    terminalChat: createTerminalChatService({
      models: {
        piModels: async () =>
          (await core.modelState.availableModels()).map((model) => ({
            id: `${model.provider}/${model.id}`,
            label: model.name || model.id,
          })),
      },
      providerUsage: usage.read,
    }),
    lspSessions: createLspSessions(),
    copilot: createCopilotServer({
      folder: profilePaths(core.options.config.database).copilotServer,
    }),
  };
};

const createApplicationParts = (core: ApplicationCore, opened: Partial<LateParts>) => {
  const { harness, engine, options, late } = core;
  const usage = createUsageReader(core.config, options.modelOptions);

  const ticketCi = createTicketCiReaders({
    harness,
    run: options.ciRun,
    readJobLog: (repository, job, signal) =>
      readJobLog(core.integrations.githubFetch, repository, job, signal),
    readJiraSite: options.readJiraSite,
    resolveOwner: async (key) => (await engine.conversationFor(key)).id,
  });

  const projects = createProfileProjects({
    ...late,
    removeChat: async (key) => {
      await core.removeChat(key);
    },
    folderRules: ownerFolderRules(options),
  });

  const lifecycle: ApplicationLifecycle = {};
  const commits = countCommits(harness);
  const views = createConversationViews(core, usage, commits.counts);

  // The link starts with the services that read the dashboard, so it's asked for once it's there.
  const dashboard = createDashboardReader(core, projects, commits.counts, () => ({
    follows: Boolean(late.link().forward()),
    held: late.link().heldReminders(),
  }));

  const instances = createInstanceServices(core, dashboard, commits.counts, views.snapshot);

  opened.link = instances.link;

  const surfaces = createExternalSurfaces(core, opened, dashboard, instances);
  const developer = createDeveloperServices(core, projects, usage);

  const rexNotifications = createRexBlockedNotifier({
    rex: developer.rex,
    terminalChat: developer.terminalChat,
    announce: instances.push.announce,
    isViewing: instances.push.viewing,
  });

  return {
    usage,
    ticketCi,
    browser: core.browser,
    ...developer,
    rexNotifications,
    projects,
    views,
    lifecycle,
    commits,
    dashboard,
    ...instances,
    ...surfaces,
  };
};

type ApplicationParts = ReturnType<typeof createApplicationParts>;

const closeApplication = async (
  {
    tools,
    workspaces,
    harness,
    discord,
    homeAssistant,
    beszel,
    agentMcp,
    antigravity,
    errorReports,
  }: ApplicationCore,
  parts: ApplicationParts,
) => {
  parts.commits.stop();
  homeAssistant.close();
  beszel.close();
  parts.browserExtension.close();
  parts.devices.close();
  parts.sites.close();
  parts.instanceStatus.close();
  parts.terminals.closeAll();
  parts.lspSessions.closeAll();
  parts.rexNotifications.close();

  const closed = await Promise.allSettled([
    discord.close(),
    errorReports.close(),
    parts.push.close(),
    parts.link.close(),
    parts.ticketCi.close(),
    parts.usage.close(),
    parts.rex.close(),
    workspaces.close(),
    tools.mcp.close(),
    agentMcp.close(),
    antigravity.close(),
    tools.codemodeSandbox.close(),
    tools.codeFinders.close(),
  ]);

  for (const result of closed) {
    if (result.status === 'rejected')
      logger.warning('Part of Visor did not close: {error}', { error: result.reason });
  }

  await harness.close(context);
};

// The definitions Settings edits: the owner's global folders and their projects' own.
const subagentFilesOf = (core: ApplicationCore, parts: ApplicationParts) =>
  createSubagentFiles({
    settings: core.readSettings,
    profileAgents: profilePaths(core.config.database).agents,
    projects: async () => (await parts.projects.readProjects()).map(({ path }) => path),
  });

// The councils Settings edits: Pi's prompts and Visor's own, global and their projects'.
const councilFilesOf = (core: ApplicationCore, parts: ApplicationParts) =>
  createCouncilFiles({
    folders: core.council.folders,
    projects: async () => (await parts.projects.readProjects()).map(({ path }) => path),
  });

// Settings, Backups, which back up and restore through a restart of this backend.
const backupsOf = (core: ApplicationCore) =>
  createBackupService({
    home: core.options.home ?? homeDirectory(),
    profile: profilePaths(core.config.database).root,
    restart: core.options.backendRestart,
    build: startupBuild,
  });

const createApplicationReads = (core: ApplicationCore, parts: ApplicationParts) => {
  const { harness, root } = core;
  const { usage } = parts;
  const models = createModelReads(core, usage);

  const code = createCodeView(core, parts.projects, parts.commits.counts);

  const settings = createSettingsFeature(
    { ...core, sharing: parts.sharing.available },
    code.forget,
    checkProjectSettings(readProjectFolders(core.late)),
  );

  return {
    harness,
    context: core.late,
    ticketCi: parts.ticketCi,
    browserExtension: parts.browserExtension,
    piFork: createPiFork(core, parts.lifecycle),
    root,
    repositoryProvider: core.integrations.repositoryProvider,
    jira: {
      createTicket: core.createTicket,
      readAssignedJiraTickets: core.integrations.jiraReader,
      readJiraBoard: () => core.integrations.jiraBoard(),
      findTicket: core.integrations.findTicket,
      boardKeys: () => readBoardKeys(harness, root),
    },
    dashboard: parts.dashboard,
    archived: (query: ArchivedQuery) =>
      readArchivedPage(
        {
          ...core.late,
          workflows: async () => workflowLookup(await core.readSettings()),
          projects: parts.projects.readProjects,
        },
        query,
      ),
    /** What the Harness has committed, for readers to tell when nothing changed. */
    commits: parts.commits.counts,
    models,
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
    backups: backupsOf(core),
    pairing: parts.pairing,
    linkedChats: core.linkedChats,
    remoteChats: core.remoteChats,
    handOffs: core.handOffs,
    /** The splits conversations propose, which the owner edits and starts, and their runs. */
    split: core.orchestration.actions,
    /** The councils a conversation runs: the card the owner starts, and its runs. */
    council: core.council.actions,
    /** Runs other linked instances start here as parts of their splits. */
    peerRuns: core.orchestration.peerRuns,
    instances: parts.instanceStatus,
    homepage: parts.homepage,
    speech: createSpeechActions(core.speech),
    memory: createMemoryActions({
      ...core.late,
      files: core.memory.files,
      projects: parts.projects.readProjects,
      review: core.memoryReview,
    }),
    instructions: core.instructions,
    subagentFiles: subagentFilesOf(core, parts),
    councilFiles: councilFilesOf(core, parts),
    panels: createPanels(core.integrations, parts.projects.readProjects, settings),
    deploy: core.integrations.deploy,
    installedTools: core.integrations.installedTools,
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

// The owner's chat starter for a todo, linking the chat to it as it's made. It works only in a
// project, never a folder that isn't one; one another instance asked for runs as its runs do.
const todoChatStarter = (
  chatOptions: ReturnType<typeof ownerChatOptions>,
  link: AdmissionLink,
  { literal, peer }: { literal: boolean; peer: boolean },
) => {
  const start = createChatStarter({
    ...chatOptions,
    ownerFolder: undefined,
    linkAdmittedChat: () => link,
    ...(literal ? { literal: true as const } : {}),
  });

  return (input: Parameters<typeof start>[0], owner: OwnerPrincipal) =>
    start(input, owner, peer ? 'agent' : undefined, peer ? { guarded: true } : {});
};

// The other linked instances' addresses, none while this one isn't linked.
const otherMembers = (link: () => LinkService) => () => {
  const view = link().view();

  return view.linked ? view.members.flatMap(({ url }) => (url === view.self ? [] : [url])) : [];
};

// The other linked instances, as a todo's Start reaches them.
const todoPeers = (core: ApplicationCore, parts: ApplicationParts): TodoPeers => ({
  self: () => {
    const view = parts.link.view();

    return view.linked ? view.self : undefined;
  },
  members: otherMembers(() => parts.link),
  other: (url) => core.late.link().other(url),
  caller: (headers) => core.late.link().caller(headers),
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

// This instance's synced todos, as a round of sync reads and writes them.
const todoRecords = (core: ApplicationCore) =>
  createLinkedRecords({ ...core.late, owner: core.options.owner }).todos;

// What the owner's own chat starters share, bar how a chat links to a todo or event.
const ownerChatOptions = (
  core: ApplicationCore,
  parts: ApplicationParts,
  folderRules: ReturnType<typeof ownerFolderRules>,
) => {
  const { readSettings, options } = core;
  const projectFolders = readProjectFolders(core.late);

  return {
    ownerFolder: (path: string) => checkOwnerFolder(path, folderRules()),
    engine: core.late.engine,
    settings: readSettings,
    profileAgents: profilePaths(options.config.database).agents,
    projects: projectFolders,
    owner: options.owner,
    readFile: core.tools.codeFinders.read,
    handOffs: core.handOffs,
    mentionInstances: () => mentionInstances(parts.link.view()),
    councilMention: core.council.actions.newChat,
    worktrees: async () => [
      ...(await readBoardItems(core.harness, core.root)).flatMap((item) =>
        item.workspace ? [item.workspace] : [],
      ),
      ...(await projectWorktrees(await projectFolders())),
    ],
    linkPullTicket: createPullTicketLinker({
      engine: core.late.engine,
      readPull: core.integrations.github.readPull,
      findTicket: core.integrations.findTicket,
      context,
    }),
  };
};

// What signing in to or out of Antigravity does beyond Pi's own flow: its servers restart, and its
// own MCP config follows.
const antigravityHooks = ({ antigravity, antigravityTools }: ApplicationCore) => ({
  signedIn: () => {
    void antigravity.close();
    void antigravityTools.sync();
  },
  signedOut: async () => {
    await antigravity.close();
    await antigravityTools.remove();
  },
  note: () => antigravityNote(antigravityTools),
});

const createApplicationActions = (core: ApplicationCore, parts: ApplicationParts) => {
  const { readSettings, options } = core;
  const { browser, projects, lifecycle } = parts;
  const localTasks = localTaskActions(core);
  const folderRules = ownerFolderRules(options);
  const chatOptions = ownerChatOptions(core, parts, folderRules);
  const antigravity = antigravityHooks(core);

  return {
    agentMcp: core.agentMcp,
    antigravityTools: core.antigravityTools,
    conversations: {
      ...createConversationActions(core),
      ...parts.views,
      ...createFlowActions(core, projects),
    },
    browser,
    sites: parts.sites,
    devices: parts.devices,
    setup: {
      ...createSetup(options.setup, readSettings, {
        signedIn: (provider) => {
          void core.modelAvailability.clearProvider(provider).catch((error: unknown) => {
            logger.warning("A provider's refused models couldn't be cleared: {error}", { error });
          });

          if (provider === ANTIGRAVITY) antigravity.signedIn();
        },
        signedOut: async (provider) => {
          if (provider === ANTIGRAVITY) await antigravity.signedOut();
        },
        notes: { [ANTIGRAVITY]: antigravity.note },
        reloadModels: () => core.modelState.reload(),
      }),
      capabilities: createCapabilitiesReader(core),
      setSkillSlashOnly: async (name: string, slashOnly: boolean) =>
        setSkillSlashOnly((await readSettings()).skillsRoot, name, slashOnly),
    },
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
        jira: {
          createTicket: core.createTicket,
          readAssignedJiraTickets: core.integrations.jiraReader,
          readJiraBoard: () => core.integrations.jiraBoard(),
        },
        startLocalTask: localTasks.startLocalTask,
        agentFor: (model) => chosenAgentSettings(core.modelState, model),
        peers: todoPeers(core, parts),
      }),
    },
    planning: { ...core.planningActions, readPlanning: core.planning.read },
    projects: createProjectActionsView(projects),
    folders: { rules: folderRules },
    chats: {
      remove: core.removeChat,
      removableRuns: createRemovableRuns(core.late),
      // The owner's own new chats, the only ones that may work in any folder they choose.
      createChat: createChatStarter({
        ...chatOptions,
        linkAdmittedChat: core.planningActions.linkAdmittedChat,
      }),
    },
    crons: core.crons,
    pins: createPinContext(core.late, projects.readProjects),
    notices: createNoticeContext(core.late, parts.dashboard, parts.dismissals),
    close: () => {
      lifecycle.closing ??= closeApplication(core, parts);

      return lifecycle.closing;
    },
  };
};

// Older profiles' Projects folder becomes projects once, and stored ones are checked against the
// folder rules; neither failing stops the start.
const checkProjects = async (
  options: ApplicationOptions,
  core: ApplicationCore,
  parts: ReturnType<typeof createApplicationParts>,
) => {
  await carryOverProjectsFolder(
    options.settings,
    parts.projects,
    core.integrations.repositoryProvider,
  ).catch((error: unknown) => {
    logger.warning("The Projects folder's repositories couldn't become projects: {error}", {
      error,
    });
  });
  await parts.projects.checkStoredProjects().then(
    (refused) => {
      if (refused)
        logger.warning('{refused} stored projects or worktree folders are refused and unused.', {
          refused,
        });
    },
    (error: unknown) => {
      logger.warning("Stored projects couldn't be checked against the folder rules: {error}", {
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
  await timeStartupAsync('projects', () => checkProjects(options, core, parts));
  await timeStartupAsync('link', () => parts.link.start());
  await timeStartupAsync('revive', () =>
    reviveCutOffTasks(core.harness, async () => {
      await core.crons.reviveCrons();
      await core.heartbeat.revive();
      await core.memoryReview.revive();
    }),
  );

  // Before Home Assistant can ask again, as no wait survives a restart.
  await abandonVoiceWaits(core.late);
  // Resume recovered runs only after Pi's models have loaded.
  void core.modelState.ready
    .then(() => core.harness.resume())
    .catch((error: unknown) => {
      if (parts.lifecycle.closing)
        logger.debug('Skipped resuming runs because Visor is closing: {error}', { error });
      else logger.warning('Recovered runs could not resume: {error}', { error });
    });
  void core.discord.start().catch((error) => {
    logger.warning('Discord could not start: {error}', { error });
  });
  void core.homeAssistant.start();
  void core.vault.start();
  core.beszel.start();
  void parts.push.start().catch((error) => {
    logger.warning('Push notifications could not start: {error}', { error });
  });
  parts.rexNotifications.start();
};

export const openApplication = async (options: ApplicationOptions) => {
  options.signal?.throwIfAborted();

  const lateServices = createLateServices();
  const core = await openApplicationCore(options, lateServices);
  const parts = createApplicationParts(core, lateServices.opened);

  try {
    await startApplicationServices(options, core, parts);

    const opened = {
      ...createApplicationReads(core, parts),
      ...createApplicationActions(core, parts),
    };

    const profile = profilePaths(options.config.database);

    const frame = openFrame(opened, {
      secrets: core.secrets,
      lan: () => options.frameLan?.(),
      authorities: () => parts.sharing.frameAuthorities(),
      appFolder: profile.frameApp,
    });

    const needs = openNeeds(opened, core.integrations.ghInstalled);

    const avatars = createAvatars({
      rows: options.gitAvatars?.rows ?? createMemoryAvatarRows(),
      github: core.integrations.githubFetch,
      secret: options.gitAvatars?.secret ?? core.secrets('git-avatars'),
      folder: profile.gitAvatars,
      loadImage: options.gitAvatars?.loadImage,
    });

    const git = createGit(
      gitDependencies(
        { ...opened, complete: createCommitMessageCompleter(core.modelState, core.readSettings) },
        profile.pushPasses,
        avatars,
        options.trash,
      ),
    );

    lateServices.opened.needs = needs;

    return {
      ...opened,
      frame,
      lentPanes: parts.lentPanes,
      terminalChat: parts.terminalChat,
      errorReports: core.errorReports,
      needs,
      git,
      close: () => {
        frame.close();
        parts.sharing.close();

        return opened.close();
      },
    };
  } catch (error) {
    await closeApplication(core, parts);
    throw error;
  }
};

export type Application = Awaited<ReturnType<typeof openApplication>>;

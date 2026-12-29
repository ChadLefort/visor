import { join } from 'node:path';

import { CodemodeSandbox } from '@earendil-works/pi-codemode';
import { createRegistry, defineExtension } from '@earendil-works/pi-durable';
import type { Extension, ToolRegistration } from '@earendil-works/pi-durable';
import { createCodemodeExtension } from '@earendil-works/pi-durable/codemode';
import { projectInstructionsLimit } from '@visor/shared/agents/project-instructions';
import type { SettingsValues } from '@visor/shared/settings/settings';
import { TOOL_NAMES } from '@visor/shared/tools/tool-catalog';
import { workflowLookup } from '@visor/shared/workflow/workflow-config';

import { createAgentDesktopExtension } from '~/server/agent-desktop/section';
import type { Antigravity } from '~/server/antigravity/antigravity';
import { createConnectedTabExtension } from '~/server/browser-extension/tools';
import type { ConnectedTabControl } from '~/server/browser-extension/tools';
import { createDesktopBrowsers } from '~/server/browser/desktop';
import type { DesktopBrowsers } from '~/server/browser/desktop';
import { createChatPanes } from '~/server/browser/panes';
import type { ChatPanes } from '~/server/browser/panes';
import type { RelayedPanes } from '~/server/browser/relay/client';
import { resolveBrowserScope } from '~/server/browser/scope';
import { browserSection, createBrowserTools, vaultSection } from '~/server/browser/tools';
import { createChatAnswerExtension } from '~/server/chats/answer-tool';
import type { AnswerOptions } from '~/server/chats/answer-tool';
import type { LinkedReportTask } from '~/server/chats/linked-chats';
import { nothingToAddTool } from '~/server/chats/nothing-to-add-tool';
import type { ChatPruner } from '~/server/chats/prune';
import type { StartChat, StartChatOn } from '~/server/chats/start-chat-tool';
import { targetsSection } from '~/server/chats/targets-section';
import type { Targets } from '~/server/chats/targets-section';
import {
  canPublishClaudeArtifact,
  hasClaudeArtifactLogin,
} from '~/server/claude-artifacts/availability';
import { publishClaudeArtifact } from '~/server/claude-artifacts/cli';
import { createClaudeArtifactExtension } from '~/server/claude-artifacts/tool';
import { createCodeFinders } from '~/server/code/search/finders';
import { createCodeTools } from '~/server/code/tools';
import type { ShellTask } from '~/server/conversation-shell/task';
import type { Councils } from '~/server/council/runtime';
import type { CronActions } from '~/server/crons/actions';
import type { CronTask } from '~/server/crons/task';
import { createCronToolsExtension } from '~/server/crons/tools';
import { profilePaths } from '~/server/database/profile-paths';
import type { DeviceScreens } from '~/server/devices/screens';
import { createDiscordExtension } from '~/server/discord/extension';
import type { DiscordReplyTask } from '~/server/discord/reply-task';
import { createRunStatsExtension, ownToolNames } from '~/server/error-reports/run-stats';
import type { RunStats } from '~/server/error-reports/run-stats';
import type { Confinement } from '~/server/files/confinement';
import type { GoogleConfigStore } from '~/server/google/config';
import type { GwsRunner } from '~/server/google/gws';
import { createGoogleExtension } from '~/server/google/tools';
import type { HeartbeatTask } from '~/server/heartbeat/task';
import type { HomeAssistantClient } from '~/server/home-assistant/client';
import { createHomeAssistantExtension } from '~/server/home-assistant/tools';
import { hasImageLogin } from '~/server/images/availability';
import { generatedImagesDirectory } from '~/server/images/directory';
import { imageLabelsExtension } from '~/server/images/labels';
import { oversizedImagesExtension } from '~/server/images/oversized';
import { createImageExtension } from '~/server/images/tool';
import { webpExtension } from '~/server/images/webp';
import { createInstructionsExtension } from '~/server/instructions/instructions';
import type { Instructions } from '~/server/instructions/instructions';
import {
  createDirectoryInstructionsNote,
  createProjectInstructionsExtension,
} from '~/server/instructions/project-instructions';
import type { JiraView } from '~/server/jira/board-reads';
import type { JiraWatcher } from '~/server/jira/runtime';
import { createJiraToolExtension } from '~/server/jira/tool';
import type { AgentMcp } from '~/server/mcp/agent-mcp';
import { mcpCallTask } from '~/server/mcp/gate';
import { createMcpServers, readMcpConfig } from '~/server/mcp/servers';
import type { McpServers } from '~/server/mcp/servers';
import { createMemoryExtension } from '~/server/memory/extension';
import type { MemoryExtensionOptions } from '~/server/memory/extension';
import type { MemoryReviewTask } from '~/server/memory/review/task';
import type { ManualCompactions } from '~/server/models/compaction/manual';
import type { FastMode } from '~/server/models/fast-mode';
import { createAvailabilityWatch } from '~/server/models/model-availability';
import type { ModelAvailabilityStore } from '~/server/models/model-availability';
import type { Orchestration } from '~/server/orchestration/runtime';
import type { PlanningContext } from '~/server/planning/context';
import { createOwnerPlanningExtension } from '~/server/planning/owner-tools';
import type { OwnerPlanning } from '~/server/planning/owner-tools';
import { createPlanningExtension } from '~/server/planning/tools';
import { runningBundle } from '~/server/runtime/app-bundle';
import { codemodeGuidanceExtension, codemodeListing } from '~/server/runtime/codemode-guidance';
import type { Config } from '~/server/runtime/config';
import { failedScriptExtension } from '~/server/runtime/failed-script';
import { homeDirectory, piAgentDir } from '~/server/runtime/home';
import type { ApplicationOptions } from '~/server/runtime/options';
import { steadyRunSections } from '~/server/runtime/run-sections';
import { scriptedScreens } from '~/server/runtime/scripted-screens';
import { toolOrderExtension } from '~/server/runtime/tool-order';
import { createToolSearchExtension } from '~/server/runtime/tool-search';
import { enabledTools, installExtensions } from '~/server/runtime/tool-settings';
import type { NativeToolsGate } from '~/server/sandbox/native-tools';
import { createSandboxedCodingTools } from '~/server/sandbox/tools';
import type { Scripts } from '~/server/scripts/scripts';
import { createScriptsExtension } from '~/server/scripts/tool';
import type { ReadSettings } from '~/server/settings/repository';
import { createSkillsExtension } from '~/server/skills/catalog';
import type { Speech } from '~/server/speech/speech';
import { createVoiceNoteExtension } from '~/server/speech/tool';
import type { Vault } from '~/server/vault/bitwarden';
import { hasGithubLogin } from '~/server/vm-branches/ticket-in-vm';
import { createTicketToolsExtension } from '~/server/vm-branches/tools';
import type { ModelsInVm } from '~/server/vm-models/runtime';
import type { Asks } from '~/server/vm-runs/asks';
import type { VmRuns } from '~/server/vm-runs/vm-runs';
import { createVmExtension } from '~/server/vm-visors/agent-section';
import { createWebTools } from '~/server/web/tools';
import { createPanesExtension } from '~/server/window-panes/tools';
import type { WindowPanes } from '~/server/window-panes/tools';
import { createArtifactTool } from '~/server/workflow/artifacts';
import { askHook, askSection, createAskTool } from '~/server/workflow/ask';
import { checklistTool } from '~/server/workflow/checklist';
import { createChooseWorkflowTool } from '~/server/workflow/choose-workflow';
import { createCommentTool } from '~/server/workflow/comment-tools';
import type { Engine } from '~/server/workflow/engine';
import { createGuardExtension } from '~/server/workflow/guard';
import { createHandOffTools } from '~/server/workflow/hand-off';
import { repeatedBlocksHook } from '~/server/workflow/repeated-blocks';
import type { SendNow } from '~/server/workflow/send-now';
import { createStageTool } from '~/server/workflow/stage-tool';
import { createAgentsSection } from '~/server/workflow/subagents/delegation';
import { subagentTasks } from '~/server/workflow/subagents/follow-up';
import { createWorkspaceTools, linkTool, tidyUpTool } from '~/server/workflow/tools';
import type { Workspaces } from '~/server/workspaces/managed';

import type { Lifecycle } from './lifecycle';

type ExtensionDependencies = {
  shellTask: ShellTask;
  sendNow: Pick<SendNow, 'extension'>;
  compactions: Pick<ManualCompactions, 'extension'>;
  connectedTabs: () => ConnectedTabControl;
  windowPanes: () => WindowPanes;
  deviceScreens: () => DeviceScreens;
  config: Config;
  confinement: Confinement;
  discordConnected: () => boolean;
  fast: FastMode;
  nativeTools: NativeToolsGate;
  antigravity: Pick<Antigravity, 'extension'>;
  runStats: RunStats;
  modelAvailability: ModelAvailabilityStore;
  scripts: Scripts;
  speech: Speech;
  readSettings: ReadSettings;
  desktopBrowsers: DesktopBrowsers;
  relayedPanes: RelayedPanes;
  panes: ChatPanes;
  jiraWatcher: JiraWatcher;
  cronTask: CronTask;
  crons: CronActions;
  planning: PlanningContext;
  ownerPlanning: OwnerPlanning;
  startChat: StartChat;
  startChatOn: StartChatOn;
  chatAnswers: AnswerOptions;
  targets: Targets;
  linkedReportTask: LinkedReportTask;
  vmRuns: Pick<VmRuns, 'task'>;
  orchestration: Pick<Orchestration, 'tools' | 'tasks'>;
  council: Pick<Councils, 'tools' | 'tasks' | 'worktreeCouncil'>;
  heartbeatTask: HeartbeatTask;
  chatPruner: ChatPruner;
  discordReplyTask: DiscordReplyTask;
  agentMemory: MemoryExtensionOptions;
  memoryReviewTask: MemoryReviewTask;
  instructions: Instructions;
  home: { client: HomeAssistantClient };
  vault: Vault;
  googleConfig: GoogleConfigStore;
  gws: GwsRunner;
  workspaces: () => Workspaces;
  engine: () => Engine;
  projectDirectories: () => Promise<string[]>;
  projectVm: (project: string) => Promise<string | undefined>;
  mcp: McpServers;
  codemodeSandbox: CodemodeSandbox;
  codeFinders: ReturnType<typeof createCodeFinders>;
  vm: { copy: boolean } | undefined;
  modelsInVm: Pick<ModelsInVm, 'extension'> | undefined;
  insideVm: { asks: Pick<Asks, 'ticket'> } | undefined;
  jira: () => JiraView;
};

const readWorkflows = (readSettings: ReadSettings) => async () =>
  workflowLookup(await readSettings());

const agentSources = ({
  readSettings,
  config,
  modelsInVm,
}: Pick<ExtensionDependencies, 'readSettings' | 'config' | 'modelsInVm'>) => ({
  settings: readSettings,
  profileAgents: profilePaths(config.database).agents,
  inVm: modelsInVm !== undefined,
});

type HandOffTools = ReturnType<typeof createHandOffTools>;

const createWorkflowExtension = (dependencies: ExtensionDependencies, handOff: HandOffTools) =>
  defineExtension({
    name: 'durable.workflow',
    tools: [
      createStageTool(readWorkflows(dependencies.readSettings), dependencies.engine),
      createChooseWorkflowTool(dependencies.readSettings, dependencies.engine),
      createAskTool({ inVm: dependencies.insideVm !== undefined }),
      checklistTool,
      nothingToAddTool,
      tidyUpTool,
      createArtifactTool(dependencies.confinement),
      linkTool,
      handOff.local,
      ...createWorkspaceTools(
        dependencies.workspaces,
        dependencies.readSettings,
        dependencies.projectDirectories,
        readWorkflows(dependencies.readSettings),
        dependencies.projectVm,
        dependencies.council.worktreeCouncil,
      ),
      createCommentTool(dependencies.codeFinders, dependencies.confinement),
      dependencies.orchestration.tools.local,
      ...dependencies.council.tools,
    ],
    tasks: [
      dependencies.jiraWatcher,
      ...subagentTasks,
      dependencies.linkedReportTask,
      dependencies.vmRuns.task,
      ...dependencies.orchestration.tasks,
      ...dependencies.council.tasks,
    ],
    sections: [
      askSection,
      targetsSection(dependencies.targets),
      createAgentsSection(agentSources(dependencies)),
    ],
    hooks: [askHook, repeatedBlocksHook],
  });

const createOwnerExtensions = (dependencies: ExtensionDependencies): Extension[] => [
  createCronToolsExtension(dependencies.crons),
  createPlanningExtension(dependencies.planning),
  createJiraToolExtension({
    jira: dependencies.jira,
    readWorkflows: readWorkflows(dependencies.readSettings),
  }),
  createOwnerPlanningExtension(dependencies.ownerPlanning),
  createHomeAssistantExtension(dependencies.home),
  createGoogleExtension({
    gws: dependencies.gws,
    configured: async () => Boolean(await dependencies.googleConfig.read()),
  }),
  createScriptsExtension(dependencies.scripts),
  createChatAnswerExtension(dependencies.chatAnswers),
  createVoiceNoteExtension(dependencies.speech),
  createConnectedTabExtension(dependencies.connectedTabs),
  createPanesExtension(dependencies.windowPanes),
];

const createVmExtensions = (
  { insideVm, readSettings }: ExtensionDependencies,
  { copy }: { copy: boolean },
): Extension[] => [
  createVmExtension({
    copy,
    ports: async () => (await readSettings()).managedPortRange,
    githubLogin: hasGithubLogin,
  }),
  ...(copy && insideVm
    ? [
        createTicketToolsExtension({
          asks: insideVm.asks,
          readWorkflows: readWorkflows(readSettings),
        }),
      ]
    : []),
];

const createServiceExtensions = (dependencies: ExtensionDependencies): Extension[] => [
  createDiscordExtension({
    replyTask: dependencies.discordReplyTask,
    connected: dependencies.discordConnected,
  }),
  createImageExtension({
    directory: generatedImagesDirectory(dependencies.config),
    confinement: dependencies.confinement,
    send: fetch,
  }),
  createClaudeArtifactExtension({
    confinement: dependencies.confinement,
    publish: publishClaudeArtifact,
    signedIn: hasClaudeArtifactLogin,
  }),
];

const createExtensions = (dependencies: ExtensionDependencies, handOff: HandOffTools) => {
  const { config, readSettings, desktopBrowsers, panes, codeFinders, confinement, vm } =
    dependencies;

  const places = { home: homeDirectory(), profile: profilePaths(config.database).root };

  const extensions: Extension[] = [
    createInstructionsExtension(dependencies.instructions),
    createProjectInstructionsExtension({
      ...places,
      globalFile: join(places.profile, 'AGENTS.md'),
      confinement,
      limit: async () => projectInstructionsLimit(await readSettings()),
    }),
    createSandboxedCodingTools({
      confinement,
      onFileUse: createDirectoryInstructionsNote(places),
    }),
    defineExtension({ name: 'owner-shell', tasks: [dependencies.shellTask] }),
    defineExtension({ name: 'durable.mcp-call', tasks: [mcpCallTask] }),
    dependencies.sendNow.extension,
    dependencies.compactions.extension,
    createGuardExtension(readWorkflows(readSettings)),
    dependencies.fast.extension,
    ...(dependencies.modelsInVm ? [dependencies.modelsInVm.extension] : []),
    dependencies.nativeTools.extension,
    dependencies.antigravity.extension,
    createAvailabilityWatch(dependencies.modelAvailability),
    imageLabelsExtension,
    oversizedImagesExtension,
    webpExtension,
    createRunStatsExtension(dependencies.runStats, (tool) => toolName(tool)),
    createWorkflowExtension(dependencies, handOff),
    defineExtension({ name: 'durable.crons', tasks: [dependencies.cronTask] }),
    createMemoryExtension(dependencies.agentMemory),
    ...(vm ? createVmExtensions(dependencies, vm) : createOwnerExtensions(dependencies)),
    defineExtension({ name: 'durable.heartbeat', tasks: [dependencies.heartbeatTask] }),
    defineExtension({ name: 'durable.memory-review', tasks: [dependencies.memoryReviewTask] }),
    defineExtension({ name: 'durable.chat-prune', tasks: [dependencies.chatPruner] }),
    ...createServiceExtensions(dependencies),
    defineExtension({ name: 'durable.web', tools: createWebTools({ preferences: readSettings }) }),
    defineExtension({
      name: 'durable.code',
      tools: createCodeTools(codeFinders, confinement),
    }),
    defineExtension({
      name: 'durable.browser',
      sections: [browserSection, vaultSection],
      tools: createBrowserTools(
        resolveBrowserScope(desktopBrowsers, panes, readSettings, dependencies.vault),
        confinement,
        dependencies.deviceScreens,
      ),
    }),
    createAgentDesktopExtension(runningBundle().tools),
    createSkillsExtension(readSettings),
    createToolSearchExtension({
      generate_image: hasImageLogin,
      claude_artifact: canPublishClaudeArtifact(hasClaudeArtifactLogin),
      pull_request: () => !hasGithubLogin(),
    }),
    codemodeListing(
      createCodemodeExtension({
        sandbox: dependencies.codemodeSandbox,
        models: false,
      }),
    ),
    codemodeGuidanceExtension,
    failedScriptExtension,
    toolOrderExtension,
  ];

  const toolName = ownToolNames(extensions);

  return steadyRunSections(extensions);
};

const withTools = (extensions: readonly Extension[], tools: readonly ToolRegistration[]) => {
  const byName = new Map(tools.map((tool) => [tool.name, tool]));

  return extensions.map((extension) =>
    extension.tools?.some(({ name }) => byName.has(name))
      ? { ...extension, tools: extension.tools.map((item) => byName.get(item.name) ?? item) }
      : extension,
  );
};

type ToolServices = Pick<
  ExtensionDependencies,
  'desktopBrowsers' | 'panes' | 'mcp' | 'codemodeSandbox' | 'codeFinders'
>;

type RegistryOptions = Pick<ApplicationOptions, 'desktopBrowsers' | 'codeFinders' | 'extensions'>;

export const createToolRegistry = async (
  dependencies: Omit<ExtensionDependencies, keyof ToolServices> & {
    agentMcp: Pick<AgentMcp, 'toolsChanged'>;
    lifecycle: Pick<Lifecycle, 'closes'>;
  },
  options: RegistryOptions = {},
) => {
  const { lifecycle, readSettings, agentMcp } = dependencies;
  const { desktopBrowsers = createDesktopBrowsers(), extensions: added = [] } = options;
  const registry = createRegistry();

  const mcp = createMcpServers({
    servers: () => readMcpConfig(piAgentDir(), dependencies.config),
    onChange: () => install(),
  });

  const codemodeSandbox = new CodemodeSandbox({ memoryLimitBytes: 256 * 1024 * 1024 });
  const codeFinders = createCodeFinders(options.codeFinders);

  lifecycle.closes(() => codemodeSandbox.close());
  lifecycle.closes(() => mcp.close());
  lifecycle.closes(() => codeFinders.close());

  const panes = createChatPanes(desktopBrowsers, dependencies.relayedPanes);
  const services: ToolServices = { desktopBrowsers, panes, mcp, codemodeSandbox, codeFinders };

  const handOff = createHandOffTools(
    agentSources(dependencies),
    dependencies.startChat,
    dependencies.startChatOn,
    readWorkflows(readSettings),
  );

  const extensions = createExtensions({ ...dependencies, ...services }, handOff);

  let disabledTools = (await readSettings()).disabledTools;
  let linked = false;
  let vms = false;

  const install = () => {
    const codemode = !disabledTools?.includes(TOOL_NAMES.codemode);

    const elsewhere = [
      ...(linked || vms ? [handOff.linked] : []),
      ...(linked || vms ? [dependencies.orchestration.tools.linked] : []),
    ];

    const offered = scriptedScreens(withTools(extensions, elsewhere), codemode);

    installExtensions(registry, [...offered, ...mcp.extensions(codemode), ...added], disabledTools);
  };

  const reinstall = () => {
    install();
    void agentMcp.toolsChanged();
  };

  install();
  void mcp.sync((await readSettings()).disabledMcpServers);

  return {
    ...services,
    registry,
    extensions,
    enabledTools: () => enabledTools(extensions, disabledTools),
    applySettings: (settings: Pick<SettingsValues, 'disabledTools' | 'disabledMcpServers'>) => {
      if (!Bun.deepEquals(settings.disabledTools, disabledTools)) {
        disabledTools = settings.disabledTools;
        reinstall();
      }

      void mcp.sync(settings.disabledMcpServers);
    },
    applyLink: (next: boolean) => {
      if (next === linked) return;

      linked = next;
      reinstall();
    },
    applyVms: (next: boolean) => {
      if (next === vms) return;

      vms = next;
      reinstall();
    },
  };
};

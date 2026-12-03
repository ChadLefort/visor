import { join } from 'node:path';

import { CodemodeSandbox } from '@earendil-works/pi-codemode';
import { getAgentDir } from '@earendil-works/pi-coding-agent';
import { createRegistry, defineExtension } from '@earendil-works/pi-durable';
import type { ConversationId, Extension, ToolRegistration } from '@earendil-works/pi-durable';
import { createCodemodeExtension } from '@earendil-works/pi-durable/codemode';
import type { SettingsValues } from '@visor/shared/settings/settings';
import { TOOL_NAMES } from '@visor/shared/tools/tool-catalog';
import { workflowLookup } from '@visor/shared/workflow/workflow-config';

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
import type { LinkedReportTask } from '~/server/chats/linked-chats';
import { nothingToAddTool } from '~/server/chats/nothing-to-add-tool';
import type { ChatPruner } from '~/server/chats/prune';
import { createStartChatTools } from '~/server/chats/start-chat-tool';
import type { StartChat, StartChatOn } from '~/server/chats/start-chat-tool';
import { targetsSection } from '~/server/chats/targets-section';
import type { Targets } from '~/server/chats/targets-section';
import { createCodeFinders } from '~/server/code/search/finders';
import type { CodeFinderOptions } from '~/server/code/search/finders';
import { createCodeTools } from '~/server/code/tools';
import type { ShellTask } from '~/server/conversation-shell/task';
import type { ChatSearch } from '~/server/conversations/search';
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
import type { GoogleConfigStore } from '~/server/google/config';
import type { GwsRunner } from '~/server/google/gws';
import { createGoogleExtension } from '~/server/google/tools';
import type { HeartbeatTask } from '~/server/heartbeat/task';
import type { HomeAssistantClient } from '~/server/home-assistant/client';
import { createHomeAssistantExtension } from '~/server/home-assistant/tools';
import { generatedImagesDirectory } from '~/server/images/directory';
import { imageLabelsExtension } from '~/server/images/labels';
import { createImageExtension } from '~/server/images/tool';
import { createInstructionsExtension } from '~/server/instructions/instructions';
import type { Instructions } from '~/server/instructions/instructions';
import {
  createDirectoryInstructionsNote,
  createProjectInstructionsExtension,
} from '~/server/instructions/project-instructions';
import type { JiraWatcher } from '~/server/jira/runtime';
import { mcpCallTask } from '~/server/mcp/gate';
import { createMcpServers, readMcpConfig } from '~/server/mcp/servers';
import type { McpServers } from '~/server/mcp/servers';
import { createMemoryExtension } from '~/server/memory/extension';
import type { MemoryStore } from '~/server/memory/files';
import type { MemoryReviewTask } from '~/server/memory/review/task';
import type { FastMode } from '~/server/models/fast-mode';
import { createAvailabilityWatch } from '~/server/models/model-availability';
import type { ModelAvailabilityStore } from '~/server/models/model-availability';
import type { Orchestration } from '~/server/orchestration/runtime';
import type { PlanningContext } from '~/server/planning/context';
import { createOwnerPlanningExtension } from '~/server/planning/owner-tools';
import type { OwnerPlanning } from '~/server/planning/owner-tools';
import { createPlanningExtension } from '~/server/planning/tools';
import { codemodeGuidanceExtension } from '~/server/runtime/codemode-guidance';
import type { Config } from '~/server/runtime/config';
import { homeDirectory } from '~/server/runtime/home';
import { toolSearchExtension } from '~/server/runtime/tool-search';
import { enabledTools, installExtensions } from '~/server/runtime/tool-settings';
import type { NativeToolsGate } from '~/server/sandbox/native-tools';
import type { SandboxRule } from '~/server/sandbox/rules';
import type { Sandbox } from '~/server/sandbox/shell';
import { createSandboxedCodingTools } from '~/server/sandbox/tools';
import type { Scripts } from '~/server/scripts/scripts';
import { createScriptsExtension } from '~/server/scripts/tool';
import type { ReadSettings } from '~/server/settings/repository';
import { createSkillsExtension } from '~/server/skills/catalog';
import type { Speech } from '~/server/speech/speech';
import { createVoiceNoteExtension } from '~/server/speech/tool';
import type { Vault } from '~/server/vault/bitwarden';
import { createWebTools } from '~/server/web/tools';
import { createArtifactTool } from '~/server/workflow/artifacts';
import { checklistTool } from '~/server/workflow/checklist';
import { createChooseWorkflowTool } from '~/server/workflow/choose-workflow';
import { createCommentTool } from '~/server/workflow/comment-tools';
import type { Engine } from '~/server/workflow/engine';
import { createGuardExtension } from '~/server/workflow/guard';
import { repeatedBlocksHook } from '~/server/workflow/repeated-blocks';
import { createReturnToStageTool } from '~/server/workflow/return-stage';
import type { SendNow } from '~/server/workflow/send-now';
import {
  createAgentsSection,
  createDelegateTool,
  subagentTasks,
} from '~/server/workflow/subagents/delegation';
import {
  suggestRepliesHook,
  suggestRepliesSection,
  suggestRepliesTool,
} from '~/server/workflow/suggest-replies';
import {
  askQuestionTool,
  createStageReportTool,
  createWorkspaceTools,
  linkTool,
  tidyUpTool,
} from '~/server/workflow/tools';
import { prepareWorkspaceExecution } from '~/server/workspaces/execution';
import type { Workspaces } from '~/server/workspaces/managed';

type ExtensionDependencies = {
  shellTask: ShellTask;
  sendNow: Pick<SendNow, 'extension'>;
  connectedTabs: () => ConnectedTabControl;
  deviceScreens: () => DeviceScreens;
  workspaceExecutable?: string;
  config: Config;
  rules: readonly SandboxRule[];
  sandbox: Sandbox | null;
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
  targets: Targets;
  linkedReportTask: LinkedReportTask;
  orchestration: Pick<Orchestration, 'tools' | 'tasks'>;
  council: Pick<Councils, 'tools' | 'tasks'>;
  heartbeatTask: HeartbeatTask;
  chatPruner: ChatPruner;
  discordReplyTask: DiscordReplyTask;
  memory: { files: MemoryStore; search: ChatSearch; root: () => ConversationId };
  memoryReviewTask: MemoryReviewTask;
  instructions: Instructions;
  home: { client: HomeAssistantClient };
  vault: Vault;
  googleConfig: GoogleConfigStore;
  gws: GwsRunner;
  workspaces: () => Workspaces;
  engine: () => Engine;
  projectDirectories: () => Promise<string[]>;
  mcp: McpServers;
  codemodeSandbox: CodemodeSandbox;
  codeFinders: ReturnType<typeof createCodeFinders>;
};

const readWorkflows = (readSettings: ReadSettings) => async () =>
  workflowLookup(await readSettings());

const agentSources = ({ readSettings, config }: ExtensionDependencies) => ({
  settings: readSettings,
  profileAgents: profilePaths(config.database).agents,
});

type StartChatTools = ReturnType<typeof createStartChatTools>;

const createWorkflowExtension = (dependencies: ExtensionDependencies, startChat: StartChatTools) =>
  defineExtension({
    name: 'durable.workflow',
    tools: [
      createStageReportTool(readWorkflows(dependencies.readSettings), dependencies.engine),
      createReturnToStageTool(readWorkflows(dependencies.readSettings), dependencies.engine),
      createChooseWorkflowTool(dependencies.readSettings, dependencies.engine),
      askQuestionTool,
      checklistTool,
      suggestRepliesTool,
      nothingToAddTool,
      tidyUpTool,
      createArtifactTool(dependencies.rules),
      linkTool,
      createDelegateTool(agentSources(dependencies)),
      startChat.local,
      ...createWorkspaceTools(
        dependencies.workspaces,
        dependencies.readSettings,
        dependencies.projectDirectories,
        readWorkflows(dependencies.readSettings),
        dependencies.workspaceExecutable,
      ),
      createCommentTool(dependencies.codeFinders, dependencies.rules),
      ...dependencies.orchestration.tools,
      ...dependencies.council.tools,
    ],
    tasks: [
      dependencies.jiraWatcher,
      ...subagentTasks,
      dependencies.linkedReportTask,
      ...dependencies.orchestration.tasks,
      ...dependencies.council.tasks,
    ],
    sections: [
      suggestRepliesSection,
      targetsSection(dependencies.targets),
      createAgentsSection(agentSources(dependencies)),
    ],
    hooks: [suggestRepliesHook, repeatedBlocksHook],
  });

const createExtensions = (dependencies: ExtensionDependencies, startChat: StartChatTools) => {
  const { config, readSettings, desktopBrowsers, panes, mcp, codeFinders, rules } = dependencies;
  const places = { home: homeDirectory(), profile: profilePaths(config.database).root };

  const extensions: Extension[] = [
    // First, so everything more specific comes after it.
    createInstructionsExtension(dependencies.instructions),
    // The project's own, after the owner's, so the more specific ones read last.
    createProjectInstructionsExtension({
      ...places,
      globalFile: join(places.profile, 'AGENTS.md'),
      rules,
    }),
    createSandboxedCodingTools({
      rules,
      sandbox: dependencies.sandbox,
      prepareWorkspace: prepareWorkspaceExecution(dependencies.workspaceExecutable),
      onFileUse: createDirectoryInstructionsNote(places),
    }),
    defineExtension({ name: 'owner-shell', tasks: [dependencies.shellTask] }),
    defineExtension({ name: 'durable.mcp-call', tasks: [mcpCallTask] }),
    dependencies.sendNow.extension,
    createGuardExtension(readWorkflows(readSettings)),
    dependencies.fast.extension,
    dependencies.nativeTools.extension,
    dependencies.antigravity.extension,
    createAvailabilityWatch(dependencies.modelAvailability),
    imageLabelsExtension,
    createRunStatsExtension(dependencies.runStats, (tool) => toolName(tool)),
    createWorkflowExtension(dependencies, startChat),
    defineExtension({ name: 'durable.crons', tasks: [dependencies.cronTask] }),
    createCronToolsExtension(dependencies.crons),
    createPlanningExtension(dependencies.planning),
    createOwnerPlanningExtension(dependencies.ownerPlanning),
    defineExtension({ name: 'durable.heartbeat', tasks: [dependencies.heartbeatTask] }),
    defineExtension({ name: 'durable.memory-review', tasks: [dependencies.memoryReviewTask] }),
    defineExtension({ name: 'durable.chat-prune', tasks: [dependencies.chatPruner] }),
    createDiscordExtension({
      replyTask: dependencies.discordReplyTask,
      connected: dependencies.discordConnected,
    }),
    createMemoryExtension(dependencies.memory),
    createHomeAssistantExtension(dependencies.home),
    createGoogleExtension({
      gws: dependencies.gws,
      configured: async () => Boolean(await dependencies.googleConfig.read()),
    }),
    createScriptsExtension(dependencies.scripts),
    createVoiceNoteExtension(dependencies.speech),
    createImageExtension({
      directory: generatedImagesDirectory(config),
      rules,
    }),
    defineExtension({ name: 'durable.web', tools: createWebTools({ preferences: readSettings }) }),
    defineExtension({
      name: 'durable.code',
      tools: createCodeTools(codeFinders, rules),
    }),
    defineExtension({
      name: 'durable.browser',
      sections: [browserSection, vaultSection],
      tools: createBrowserTools(
        config,
        resolveBrowserScope(desktopBrowsers, panes, readSettings, dependencies.vault),
        rules,
        dependencies.deviceScreens,
      ),
    }),
    createConnectedTabExtension(dependencies.connectedTabs),
    createSkillsExtension(readSettings),
    toolSearchExtension,
    createCodemodeExtension({
      sandbox: dependencies.codemodeSandbox,
      namespaces: mcp.namespaces(),
    }),
    codemodeGuidanceExtension,
  ];

  // After the list, which holds the extension that asks it.
  const toolName = ownToolNames(extensions);

  return extensions;
};

const scriptedScreens = (extensions: readonly Extension[]) =>
  extensions.map((extension) => ({
    ...extension,
    tools: extension.tools?.map((tool): ToolRegistration => {
      if (tool.name !== TOOL_NAMES.screen) return tool;

      const { deferred: _deferred, ...scripted } = tool;

      return scripted;
    }),
  }));

// oxlint-disable-next-line visor/comments
// Pi Durable renders code mode's section of script-callable tools whether or not its tool is offered.
const withoutCodemode = (extensions: readonly Extension[]) =>
  extensions.map((extension) =>
    extension.tools?.some((tool) => tool.name === TOOL_NAMES.codemode)
      ? { ...extension, tools: [], sections: [] }
      : extension,
  );

export const fitCodemode = (extensions: readonly Extension[], codemode: boolean) =>
  codemode ? scriptedScreens(extensions) : withoutCodemode(extensions);

const withTool = (extensions: readonly Extension[], tool: ToolRegistration) =>
  extensions.map((extension) =>
    extension.tools?.some((item) => item.name === tool.name)
      ? {
          ...extension,
          tools: extension.tools.map((item) => (item.name === tool.name ? tool : item)),
        }
      : extension,
  );

type ToolServices = Pick<
  ExtensionDependencies,
  'desktopBrowsers' | 'panes' | 'mcp' | 'codemodeSandbox' | 'codeFinders'
>;

export const createToolRegistry = async (
  dependencies: Omit<ExtensionDependencies, keyof ToolServices>,
  desktopBrowsers: DesktopBrowsers = createDesktopBrowsers(),
  codeFinderOptions?: CodeFinderOptions,
) => {
  const { readSettings } = dependencies;
  const registry = createRegistry();

  const mcp = createMcpServers({
    servers: () => readMcpConfig(getAgentDir(), dependencies.config),
    onChange: () => install(),
  });

  const codemodeSandbox = new CodemodeSandbox({ memoryLimitBytes: 256 * 1024 * 1024 });
  const codeFinders = createCodeFinders(codeFinderOptions);
  const panes = createChatPanes(desktopBrowsers, dependencies.relayedPanes);
  const services: ToolServices = { desktopBrowsers, panes, mcp, codemodeSandbox, codeFinders };

  const startChat = createStartChatTools(
    dependencies.startChat,
    dependencies.startChatOn,
    readWorkflows(readSettings),
  );

  const extensions = createExtensions({ ...dependencies, ...services }, startChat);

  let disabledTools = (await readSettings()).disabledTools;
  let linked = false;

  const install = () => {
    const codemode = !disabledTools?.includes(TOOL_NAMES.codemode);

    const offered = fitCodemode(
      linked ? withTool(extensions, startChat.linked) : extensions,
      codemode,
    );

    installExtensions(registry, [...offered, mcp.extension(codemode)], disabledTools);
  };

  install();
  void mcp.sync((await readSettings()).disabledMcpServers);

  return {
    ...services,
    registry,
    extensions,
    enabledTools: () => enabledTools(extensions, disabledTools),
    applySettings: (settings: Pick<SettingsValues, 'disabledTools' | 'disabledMcpServers'>) => {
      disabledTools = settings.disabledTools;
      install();
      void mcp.sync(settings.disabledMcpServers);
    },
    applyLink: (next: boolean) => {
      if (next === linked) return;

      linked = next;
      install();
    },
  };
};

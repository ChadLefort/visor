import { join } from 'node:path';

import { CodemodeSandbox } from '@earendil-works/pi-codemode';
import { getAgentDir } from '@earendil-works/pi-coding-agent';
import {
  type ConversationId,
  createRegistry,
  defineExtension,
  type Extension,
  type ToolRegistration,
} from '@earendil-works/pi-durable';
import { createCodemodeExtension } from '@earendil-works/pi-durable/codemode';
import type { SettingsValues } from '@visor/shared/settings';
import { TOOL_NAMES } from '@visor/shared/tool-catalog';
import { workflowLookup } from '@visor/shared/workflow-config';

import { type Antigravity } from '~/server/antigravity/antigravity';
import {
  type ConnectedTabControl,
  createConnectedTabExtension,
} from '~/server/browser-extension/tools';
import { createDesktopBrowsers, type DesktopBrowsers } from '~/server/browser/desktop';
import { type ChatPanes, createChatPanes } from '~/server/browser/panes';
import { type RelayedPanes } from '~/server/browser/relay/client';
import { resolveBrowserScope } from '~/server/browser/scope';
import {
  browserSection,
  createBrowserTools,
  SCRIPTED_SCREEN_TOOLS,
  vaultSection,
} from '~/server/browser/tools';
import { type LinkedReportTask } from '~/server/chats/linked-chats';
import { nothingToAddTool } from '~/server/chats/nothing-to-add-tool';
import { type ChatPruner } from '~/server/chats/prune';
import {
  createStartChatTools,
  type StartChat,
  type StartChatOn,
} from '~/server/chats/start-chat-tool';
import { type Targets, targetsSection } from '~/server/chats/targets-section';
import { type CodeFinderOptions, createCodeFinders } from '~/server/code/search/finders';
import { createCodeTools } from '~/server/code/tools';
import { type ShellTask } from '~/server/conversation-shell/task';
import { type ChatSearch } from '~/server/conversations/search';
import { type Councils } from '~/server/council/runtime';
import { type CronActions } from '~/server/crons/actions';
import { type CronTask } from '~/server/crons/task';
import { createCronToolsExtension } from '~/server/crons/tools';
import { profilePaths } from '~/server/database/profile-paths';
import type { DeviceScreens } from '~/server/devices/screens';
import { createDiscordExtension } from '~/server/discord/extension';
import { type DiscordReplyTask } from '~/server/discord/reply-task';
import {
  createRunStatsExtension,
  ownToolNames,
  type RunStats,
} from '~/server/error-reports/run-stats';
import { type GoogleConfigStore } from '~/server/google/config';
import { type GwsRunner } from '~/server/google/gws';
import { createGoogleExtension } from '~/server/google/tools';
import type { HeartbeatTask } from '~/server/heartbeat/task';
import { type HomeAssistantClient } from '~/server/home-assistant/client';
import { createHomeAssistantExtension } from '~/server/home-assistant/tools';
import { generatedImagesFolder } from '~/server/images/folder';
import { imageLabelsExtension } from '~/server/images/labels';
import { createImageExtension } from '~/server/images/tool';
import { createInstructionsExtension, type Instructions } from '~/server/instructions/instructions';
import {
  createFolderInstructionsNote,
  createProjectInstructionsExtension,
} from '~/server/instructions/project-instructions';
import { type JiraWatcher } from '~/server/jira/runtime';
import { mcpCallTask } from '~/server/mcp/gate';
import { createMcpServers, type McpServers, readMcpConfig } from '~/server/mcp/servers';
import { createMemoryExtension } from '~/server/memory/extension';
import { type MemoryStore } from '~/server/memory/files';
import type { MemoryReviewTask } from '~/server/memory/review/task';
import { type FastMode } from '~/server/models/fast-mode';
import {
  createAvailabilityWatch,
  type ModelAvailabilityStore,
} from '~/server/models/model-availability';
import { type Orchestration } from '~/server/orchestration/runtime';
import { type PlanningContext } from '~/server/planning/context';
import { createOwnerPlanningExtension, type OwnerPlanning } from '~/server/planning/owner-tools';
import { createPlanningExtension } from '~/server/planning/tools';
import { codemodeGuidanceExtension } from '~/server/runtime/codemode-guidance';
import type { Config } from '~/server/runtime/config';
import { homeDirectory } from '~/server/runtime/home';
import { toolSearchExtension } from '~/server/runtime/tool-search';
import { enabledTools, installExtensions } from '~/server/runtime/tool-settings';
import { type NativeToolsGate } from '~/server/sandbox/native-tools';
import { type SandboxRule } from '~/server/sandbox/rules';
import { type Sandbox } from '~/server/sandbox/shell';
import { createSandboxedCodingTools } from '~/server/sandbox/tools';
import { type Scripts } from '~/server/scripts/scripts';
import { createScriptsExtension } from '~/server/scripts/tool';
import { type ReadSettings } from '~/server/settings/repository';
import { createSkillsExtension } from '~/server/skills/catalog';
import { type Speech } from '~/server/speech/speech';
import { createVoiceNoteExtension } from '~/server/speech/tool';
import { type Vault } from '~/server/vault/bitwarden';
import { createWebTools } from '~/server/web/tools';
import { createArtifactTool } from '~/server/workflow/artifacts';
import { checklistTool } from '~/server/workflow/checklist';
import { createChooseWorkflowTool } from '~/server/workflow/choose-workflow';
import { createCommentTool } from '~/server/workflow/comment-tools';
import { type Engine } from '~/server/workflow/engine';
import { createGuardExtension } from '~/server/workflow/guard';
import { repeatedBlocksHook } from '~/server/workflow/repeated-blocks';
import { createReturnToStageTool } from '~/server/workflow/return-stage';
import { type SendNow } from '~/server/workflow/send-now';
import {
  createDelegateTool,
  createListAgentsTool,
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
import { type Workspaces } from '~/server/workspaces/managed';

type ExtensionDependencies = {
  shellTask: ShellTask;
  sendNow: Pick<SendNow, 'extension'>;
  connectedTabs: () => ConnectedTabControl;
  /** This machine's simulators and emulators, for the screen tools. */
  deviceScreens: () => DeviceScreens;
  workspaceExecutable?: string;
  config: Config;
  /** What a sandboxed conversation can't reach, and this machine's sandbox to keep it there. */
  rules: readonly SandboxRule[];
  sandbox: Sandbox | null;
  /** Whether the Discord bot is connected, so chats hear how to send it pictures. */
  discordConnected: () => boolean;
  fast: FastMode;
  /** Keeps providers with tools of their own out of sandboxed conversations. */
  nativeTools: NativeToolsGate;
  /** Antigravity as an agent: the turn a chat asks it for. */
  antigravity: Pick<Antigravity, 'extension'>;
  runStats: RunStats;
  /** Where refused runs mark their model, and answers clear the mark. */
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
  /** The owner's todos and calendar, for their own chats. */
  ownerPlanning: OwnerPlanning;
  /** Starts a chat for Visor's `start_chat`, as split-off work. */
  startChat: StartChat;
  /** Starts one on another linked instance, which reports back. */
  startChatOn: StartChatOn;
  /** The linked instances and models agents can name. */
  targets: Targets;
  linkedReportTask: LinkedReportTask;
  /** Splitting work into runs: its tools, and the watcher that brings each run's reports back. */
  orchestration: Pick<Orchestration, 'tools' | 'runReportTask' | 'cloneTask'>;
  /** Councils: the tool that proposes one, and the tasks that run it. */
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
  /** Where every stage that begins goes, for the stage tools. */
  engine: () => Engine;
  /** The owner's project folders, for the projects a Jira ticket may move to. */
  projectFolders: () => Promise<string[]>;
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
      createListAgentsTool(agentSources(dependencies)),
      createDelegateTool(agentSources(dependencies)),
      startChat.local,
      ...createWorkspaceTools(
        dependencies.workspaces,
        dependencies.readSettings,
        dependencies.projectFolders,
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
      dependencies.orchestration.runReportTask,
      dependencies.orchestration.cloneTask,
      ...dependencies.council.tasks,
    ],
    sections: [suggestRepliesSection, targetsSection(dependencies.targets)],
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
    // Every conversation's shell and file tools leave the app's own secrets alone.
    createSandboxedCodingTools({
      rules,
      sandbox: dependencies.sandbox,
      prepareWorkspace: prepareWorkspaceExecution(dependencies.workspaceExecutable),
      onFileUse: createFolderInstructionsNote(places),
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
      folder: generatedImagesFolder(config),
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

// With code mode on, the screen tools that chain a page's steps are called from scripts only.
export const scriptedScreens = (extensions: readonly Extension[], codemode: boolean) =>
  codemode
    ? extensions.map((extension) => ({
        ...extension,
        tools: extension.tools?.map((tool) => {
          if (!SCRIPTED_SCREEN_TOOLS.has(tool.name)) return tool;

          const { deferred: _deferred, ...scripted } = tool;

          return { ...scripted, callers: ['tools'] as const };
        }),
      }))
    : extensions;

// The extensions with one tool swapped for another of the same name.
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

  // Servers come from Pi's own mcp.json; scripts run in one QuickJS sandbox for every conversation.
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

  // MCP tools live in their own extension, installed again as servers connect or Settings change.
  let disabledTools = (await readSettings()).disabledTools;
  // Whether this instance is linked to another, so start_chat can hand chats to it.
  let linked = false;

  const install = () => {
    const codemode = !disabledTools?.includes(TOOL_NAMES.codemode);

    const offered = scriptedScreens(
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
    /** What Settings leave on, for what the owner's own harnesses may use. */
    enabledTools: () => enabledTools(extensions, disabledTools),
    applySettings: (settings: Pick<SettingsValues, 'disabledTools' | 'disabledMcpServers'>) => {
      disabledTools = settings.disabledTools;
      install();
      void mcp.sync(settings.disabledMcpServers);
    },
    /**
     * Offers the hand-off to other instances from each conversation's next request on, once this
     * instance is linked to another, and takes it away once it isn't.
     */
    applyLink: (next: boolean) => {
      if (next === linked) return;

      linked = next;
      install();
    },
  };
};

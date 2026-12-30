import type { useEditorPreferences } from '@visor/editor/open-in/preferences';
import { MEMORY_WORDS } from '@visor/shared/agents/memory';
import type { Session } from '@visor/shared/auth/auth';
import { NEW_TAB_SECTIONS } from '@visor/shared/browser/new-tab-choices';
import { SEARCH_ENGINES } from '@visor/shared/browser/search-engine';
import { RELEASE_CHECK } from '@visor/shared/build/new-release';
import { HELP_LINKS } from '@visor/shared/help/help-links';
import { CONNECTOR_WORDS, HOME_LAB_CONNECTORS } from '@visor/shared/integrations/connector-words';
import { LINK_SYNC, NEARBY_WORDS, VM_INSTANCES } from '@visor/shared/link/link-words';
import { VIEWS } from '@visor/shared/navigation/views';
import type { SettingId, SettingsSnapshot, SettingsValues } from '@visor/shared/settings/settings';

import { sectionSettingId } from '../browser/new-tab/words';
import { SEARCH_ENGINE_LABEL } from '../browser/search/search-words';
import { lendPaneLabel } from '../browser/this-computer';
import type { SettingsGroupProps } from './draft';

export type SectionProps = SettingsGroupProps & {
  local: ReturnType<typeof useEditorPreferences>;
  onEditingChange: (editing: boolean, keptInPage?: boolean) => void;
  snapshot: SettingsSnapshot;
  session: Session;
  unsaved: boolean;
};

export type SectionPlace = {
  windowLook: boolean;
  background: boolean;
  permissions: boolean;
  imageGeneration: boolean;
};

export const GROUPS = [
  'General',
  'AI',
  'Work',
  'Connections',
  'This computer',
  'Advanced',
  'About',
] as const;

type SettingControl = { id: SettingId | `${string}.${string}`; label: string };

type SectionDefinition = {
  id: string;
  group: (typeof GROUPS)[number];
  title: string;
  settings: readonly SettingControl[];
  terms?: readonly string[];
  visible?: (place: SectionPlace) => boolean;
  heading?: boolean;
  ownForms?: boolean;
  summary?: (settings: SettingsValues) => string | undefined;
};

const SECTION_LIST = [
  {
    id: 'account',
    group: 'General',
    title: 'Account',
    settings: [
      { id: 'profile.name', label: 'Name' },
      { id: 'account.signIn', label: 'Sign-in' },
      { id: 'account.password', label: 'Change password' },
      { id: 'account.security', label: 'Additional sign-in methods' },
      { id: 'account.twoFactor', label: 'Two-factor authentication' },
      { id: 'account.passkeys', label: 'Passkeys' },
      { id: 'account.oidc', label: 'Single sign-on (OIDC)' },
      { id: 'account.localTrust', label: 'Device sign-in' },
      { id: 'account.setup', label: 'Setup' },
    ],
    terms: ['profile', 'password', 'sign out', 'owner', '2fa', 'passkey', 'oidc', 'sso'],
    heading: true,
    ownForms: true,
  },
  {
    id: 'appearance',
    group: 'General',
    title: 'Appearance',
    settings: [
      { id: 'appearance.theme', label: 'Theme' },
      { id: 'appearance.background', label: 'Background' },
      { id: 'appearance.pets', label: 'Working pets' },
      { id: 'appearance.sides', label: 'Messages on opposite sides' },
      { id: 'showThinking', label: 'Show thinking' },
      { id: 'appearance.sidebar', label: 'Sidebar' },
    ],
    terms: [
      'colors',
      'dark',
      'light',
      'density',
      'dots',
      'plain',
      'pets',
      'bubbles',
      'chat layout',
      'thinking',
      'reasoning',
    ],
  },
  {
    id: 'keyboard',
    group: 'General',
    title: 'Keyboard',
    settings: [
      { id: 'keyboard.vim', label: 'Vim mode' },
      { id: 'keyboard.keys', label: 'Keys' },
    ],
    terms: ['shortcuts', 'keybindings', 'vim', 'leader'],
  },
  {
    id: 'editor',
    group: 'General',
    title: 'Editor',
    settings: [
      { id: 'editor.enabled', label: 'Edit files in Visor' },
      { id: 'editor.formatOnSave', label: 'Format on save' },
      { id: 'editor.autosave', label: 'Autosave' },
      { id: 'editor.copilot', label: 'Copilot suggestions' },
      { id: 'editor.wordWrap', label: 'Word wrap' },
      { id: 'editor.relativeNumbers', label: 'Relative line numbers' },
      { id: 'editor.indentGuides', label: 'Indent guides' },
      { id: 'editor.breadcrumbs', label: 'Breadcrumbs' },
      { id: 'editor.languages', label: 'Languages' },
      { id: 'editor.vimMappings', label: 'Vim mappings' },
      { id: 'editor.preferred', label: 'Preferred editor' },
    ],
    terms: ['code', 'indent', 'ssh', 'neovim'],
  },
  {
    id: 'notifications',
    group: 'General',
    title: 'Notifications',
    settings: [
      { id: 'push.system', label: 'System alerts' },
      { id: 'push.apns', label: 'iPhone notifications' },
      { id: 'eventReminder', label: 'Default event reminder' },
      { id: 'eventNotifications', label: 'Event reminders' },
      { id: 'todoNotifications', label: 'Todo reminders' },
    ],
    terms: ['push', 'bell', 'alerts', 'apns', 'iphone', 'apple', 'relay', 'cloudflare'],
    ownForms: true,
    summary: (settings) =>
      settings.eventNotifications === false && settings.todoNotifications === false
        ? 'Reminders off'
        : undefined,
  },
  {
    id: 'calendars',
    group: 'General',
    title: 'Calendars',
    settings: [{ id: 'newEventCalendar', label: 'New events go to' }],
    terms: ['hidden calendars', 'google', 'home assistant', 'events', 'calendar colors', 'icons'],
    summary: (settings) =>
      settings.hiddenCalendars?.length ? `${settings.hiddenCalendars.length} hidden` : undefined,
  },
  {
    id: 'sidebar',
    group: 'General',
    title: 'Sidebar',
    settings: [
      ...VIEWS.map(({ id, title, railLabel = title }) => ({
        id: `sidebar.${id}` as const,
        label: railLabel,
      })),
      { id: 'sidebar.addDivider', label: 'Add divider' },
      { id: 'sidebar.reset', label: 'Reset to default' },
    ],
    terms: ['rail', 'divider', 'order', 'features', 'turn off', 'hide'],
    heading: true,
    summary: (settings) => {
      const off = settings.sidebarOff?.length;

      return off ? `${off} off` : undefined;
    },
  },
  {
    id: 'models',
    group: 'AI',
    title: 'Models',
    settings: [
      { id: 'models.default', label: 'Default model' },
      { id: 'thinkingLevel', label: 'Thinking' },
      { id: 'fastMode', label: 'Fast mode' },
      { id: 'promptCache', label: 'Keep conversations cached for' },
      { id: 'summarizeEarly', label: 'Summarize long chats early' },
      { id: 'provider', label: 'Provider ID' },
      { id: 'model', label: 'Model ID' },
      { id: 'models.picker', label: 'Models in the picker' },
    ],
    terms: ['claude', 'openai', 'prompt cache', 'compact', 'favorites', 'hidden models'],
  },
  {
    id: 'instructions',
    group: 'AI',
    title: 'Instructions and subagents',
    settings: [
      { id: 'instructions.files', label: 'AGENTS.md' },
      { id: 'instructions.subagents', label: 'Subagents' },
      { id: 'instructions.councils', label: 'Councils' },
      { id: 'agentsRoot', label: 'Agents directory' },
      { id: 'projectInstructionsLimit', label: 'Project instructions length' },
    ],
    terms: [
      'global instructions',
      'system prompt',
      'rules',
      'prompt',
      'agents',
      'project',
      'councils',
      'best of n',
      'bestOfN',
    ],
    ownForms: true,
  },
  {
    id: 'memory',
    group: 'AI',
    title: 'Memory',
    settings: [
      { id: 'memory.enabled', label: 'Memory' },
      { id: 'memory.review', label: MEMORY_WORDS.reviewTitle },
      { id: 'memory.list', label: 'Memories' },
      { id: 'memory.budgets', label: MEMORY_WORDS.budgetTitle },
      { id: 'memory.budgets.entry', label: MEMORY_WORDS.entryLength },
    ],
    terms: [
      'USER.md',
      'MEMORY.md',
      'SOUL.md',
      'notes',
      'remember',
      'review',
      'outdated',
      'flagged',
      'budget',
      'limit',
      'characters',
      'tokens',
    ],
    heading: true,
    ownForms: true,
  },
  {
    id: 'providers',
    group: 'AI',
    title: 'Providers',
    settings: [{ id: 'models.providers', label: 'Providers' }],
    terms: ['sign in', 'sign out', 'login', 'api key', 'accounts'],
    heading: true,
    ownForms: true,
  },
  {
    id: 'image-generation',
    group: 'AI',
    title: 'Image generation',
    settings: [{ id: 'models.images', label: 'Image generation' }],
    terms: ['images', 'chatgpt'],
    visible: (place) => place.imageGeneration,
  },
  {
    id: 'tools',
    group: 'AI',
    title: 'Tools, skills and MCP',
    settings: [
      { id: 'webSearchProvider', label: 'Web search' },
      { id: 'webFetchProvider', label: 'Reading web pages' },
      { id: 'disabledTools', label: 'Tools' },
      { id: 'disabledSkills', label: 'Skills' },
      { id: 'disabledMcpServers', label: 'MCP servers' },
      { id: 'skillsRoot', label: 'Skills directory' },
      { id: 'mcp.clients', label: 'MCP clients' },
    ],
    terms: ['folders', 'brave', 'firecrawl'],
    heading: true,
    ownForms: true,
  },
  {
    id: 'workflow',
    group: 'Work',
    title: 'Workflow',
    settings: [
      { id: 'workflowDefaultMode', label: 'Default mode for new tasks' },
      { id: 'jiraEnabled', label: 'Start assigned Jira tickets automatically' },
      { id: 'jiraIntervalMs', label: 'Check Jira every' },
      { id: 'automaticRunsPaused', label: 'Pause automatic runs' },
      { id: 'automaticSpendCap', label: 'Daily spend cap for automatic runs' },
      { id: 'botChatRetentionDays', label: 'Keep bot chats' },
      { id: 'projectChatRetentionDays', label: 'Keep project chats' },
    ],
    terms: ['manual', 'auto', 'cleanup', 'retention', 'cron', 'heartbeat', 'budget', 'cost'],
    summary: (settings) => (settings.workflowDefaultMode === 'auto' ? 'Auto' : 'Manual'),
  },
  {
    id: 'stages',
    group: 'Work',
    title: 'Workflow stages',
    settings: [
      { id: 'stages.workflows', label: 'Workflows' },
      { id: 'stages.file', label: 'Import or export a workflow file' },
      { id: 'stages.list', label: 'Stages' },
      { id: 'stages.stage', label: 'What the agent is told' },
      { id: 'stages.commands', label: 'Commands that check the work' },
      { id: 'stages.rules', label: 'What Visor enforces here' },
      { id: 'stages.council', label: 'Council' },
      { id: 'stages.returns', label: 'Can go back to' },
      { id: 'stages.kind', label: 'What this stage does' },
      { id: 'stages.handsBackAfter', label: 'A run hands back after' },
      { id: 'stages.draft', label: 'Open pull requests as drafts' },
      { id: 'stages.jira', label: 'Pull requests and Jira' },
    ],
    terms: [
      'prompts',
      'instructions',
      'skills',
      'validation',
      'commands',
      'pull requests',
      'drafts',
      'jira',
      'import',
      'export',
      'pipeline',
      'read-only',
    ],
    ownForms: true,
    summary: ({ workflow }) => {
      const running = workflow.stages.filter((stage) => stage.enabled).length;

      if (running === workflow.stages.length) return undefined;

      return `${running} ${running === 1 ? 'stage runs' : 'stages run'}`;
    },
  },
  {
    id: 'projects',
    group: 'Work',
    title: 'Projects',
    settings: [
      { id: 'projects.list', label: 'Projects' },
      { id: 'cloneFolder', label: 'Clone directory' },
    ],
    terms: ['worktrees', 'repositories', 'folders', 'VISOR_CLI_PATH', 'clone'],
  },
  {
    id: 'github',
    group: 'Work',
    title: 'GitHub',
    settings: [{ id: 'githubRepositories', label: 'Repositories' }],
    terms: ['pull requests', 'organizations'],
  },
  {
    id: 'jira',
    group: 'Work',
    title: 'Jira',
    settings: [
      { id: 'jira.connection', label: 'Connection' },
      { id: 'jira.defaultBoard', label: 'Default board' },
      { id: 'jiraProjects', label: 'Project keys Visor links' },
      { id: 'jiraWorkflows', label: "Each project key's workflow" },
      { id: 'jira.refresh', label: 'Refresh boards' },
      { id: 'jiraBoard', label: 'Workflow' },
      { id: 'jira.mappedBoard', label: 'Board to map' },
    ],
    terms: ['board', 'columns', 'statuses', 'mapping', 'stages', 'tickets', 'atlassian'],
    summary: (settings) => settings.jiraBoard.name,
  },
  {
    id: 'instances',
    group: 'Connections',
    title: 'Instances',
    settings: [
      { id: 'instanceName', label: "This instance's name" },
      { id: 'instances.name', label: 'Name' },
      { id: 'instances.address', label: 'Address' },
      { id: 'instances.links', label: 'Linked instances' },
      { id: 'instances.invite', label: 'Invite code' },
      ...LINK_SYNC.switches.map(({ id, label }) => ({ id, label })),
      { id: 'instances.sharing', label: 'Share on this network' },
      { id: 'instances.networkName', label: 'Network name' },
      { id: 'instances.ownAddress', label: 'Use my own address instead' },
      { id: 'instances.nearby', label: NEARBY_WORDS.title },
      { id: VM_INSTANCES.setting, label: VM_INSTANCES.label },
    ],
    terms: ['switcher', 'link', 'badge', 'sync'],
    summary: (settings) =>
      settings.instances?.length ? `${settings.instances.length} more` : undefined,
  },
  {
    id: 'browser',
    group: 'Connections',
    title: 'Browser',
    settings: [
      { id: 'searchEngine', label: SEARCH_ENGINE_LABEL },
      ...NEW_TAB_SECTIONS.map(({ id, name }) => ({
        id: sectionSettingId(id),
        label: `New tab: ${name}`,
      })),
      { id: 'newTab.reset', label: 'Reset new tab sections' },
      { id: 'chromeEndpoint', label: 'Chrome debugging address (optional)' },
      { id: 'linkedBrowserPane', label: lendPaneLabel() },
    ],
    terms: ['chrome', 'cdp', 'start page', ...SEARCH_ENGINES.map(({ name }) => name)],
  },
  {
    id: 'browser-extension',
    group: 'Connections',
    title: 'Browser extension',
    settings: [
      { id: 'extension.pair', label: 'Generate connection code' },
      { id: 'extension.clients', label: 'Connected extensions' },
    ],
    terms: ['chrome', 'captures'],
  },
  {
    id: 'frame',
    group: 'Connections',
    title: 'Frame',
    settings: [
      { id: 'frame.open', label: 'Open the dashboard' },
      { id: 'frame.pair', label: 'Pair a frame' },
      { id: 'frame.now', label: 'On the wall now' },
      { id: 'frame.devices', label: 'Where it shows' },
      { id: 'frame.brightness', label: 'Brightness' },
      { id: 'frame.photos', label: 'Photos' },
      { id: 'frame.screens', label: 'Screens' },
      { id: 'frame.night', label: 'Night' },
      { id: 'frame.app', label: 'Frame app' },
    ],
    terms: [
      'photo frame',
      'wall',
      'kiosk',
      'immich',
      'album',
      'recent photos',
      'brightness',
      'home assistant',
      'adb',
      'apk',
      'update',
      'tablet',
      'tiles',
      'columns',
      'tabs',
    ],
    ownForms: true,
  },
  {
    id: 'home-lab',
    group: 'Connections',
    title: 'Home lab',
    settings: HOME_LAB_CONNECTORS.map((id) => ({
      id: `connector.${id}` as const,
      label: CONNECTOR_WORDS[id].name,
    })),
    terms: ['connectors', 'servers', 'monitoring', 'dashboard', 'widget', 'api key'],
    ownForms: true,
  },
  {
    id: 'window',
    group: 'This computer',
    title: 'Mac app window',
    settings: [
      { id: 'window.opacity', label: 'Opacity' },
      { id: 'window.blur', label: 'Blur' },
    ],
    terms: ['transparency', 'glass'],
    visible: (place) => place.windowLook,
  },
  {
    id: 'background',
    group: 'This computer',
    title: 'Background',
    settings: [{ id: 'background.login', label: 'Start Visor when you log in' }],
    terms: ['login', 'backend'],
    visible: (place) => place.background,
  },
  {
    id: 'mac-permissions',
    group: 'This computer',
    title: 'macOS permissions',
    settings: [{ id: 'permissions.mac', label: 'macOS permissions' }],
    terms: ['accessibility', 'screen recording', 'microphone'],
    visible: (place) => place.permissions,
  },
  {
    id: 'devices',
    group: 'This computer',
    title: 'Simulators',
    settings: [{ id: 'devices.tools', label: 'Simulators and emulators' }],
    terms: ['ios', 'android', 'xcode', 'emulator', 'device'],
  },
  {
    id: 'storage',
    group: 'This computer',
    title: 'Storage',
    settings: [
      { id: 'storage.database', label: 'Database' },
      { id: 'screenshotRetentionDays', label: 'Keep screenshots' },
      { id: 'storage.largest', label: 'Largest chats' },
      { id: 'storage.files', label: 'Other files' },
    ],
    terms: ['disk', 'space', 'size', 'database', 'archived', 'free up'],
  },
  {
    id: 'backups',
    group: 'Advanced',
    title: 'Backups',
    settings: [
      { id: 'backups.beforeUpdates', label: 'Back up before each update' },
      { id: 'backups.keep', label: 'Keep' },
      { id: 'backups.now', label: 'Back up now' },
      { id: 'backups.list', label: 'Backups' },
    ],
    terms: ['backup', 'restore', 'update', 'profile', 'snapshot', 'undo'],
    ownForms: true,
  },
  {
    id: 'advanced',
    group: 'Advanced',
    title: 'Advanced',
    settings: [
      { id: 'releaseCheck', label: RELEASE_CHECK.label },
      { id: 'host', label: 'Listen address' },
      { id: 'port', label: 'Port' },
      { id: 'origin', label: 'Browser address' },
      { id: 'managedPortRange.min', label: 'First port' },
      { id: 'managedPortRange.max', label: 'Last port' },
      { id: 'orchestrator', label: 'Orchestrator' },
      { id: 'errorReports', label: 'Send error reports' },
    ],
    terms: [
      'network',
      'host',
      'ports',
      'split',
      'runs',
      'updates',
      'release',
      'sentry',
      'crash',
      'privacy',
    ],
    heading: true,
  },
  {
    id: 'help',
    group: 'About',
    title: 'Help',
    settings: HELP_LINKS.map(({ id, label }) => ({ id: `help.${id}` as const, label })),
    terms: ['docs', 'guide', 'support', 'bug', 'issue', 'changelog', 'version', 'github'],
  },
] as const satisfies readonly SectionDefinition[];

export type SectionId = (typeof SECTION_LIST)[number]['id'];

export type Section = Omit<SectionDefinition, 'id'> & { id: SectionId };

export const SECTIONS: readonly Section[] = SECTION_LIST;

export const sectionById = (id: string) => SECTIONS.find((section) => section.id === id);

export type WebSection = Section & { id: Exclude<SectionId, 'window' | 'mac-permissions'> };

// oxlint-disable-next-line visor/comments -- the Mac app draws the other two itself, in Swift
export const isWebSection = (section: Section): section is WebSection =>
  section.id !== 'window' && section.id !== 'mac-permissions';

export type WebPlace = Pick<SectionPlace, 'background' | 'imageGeneration'>;

export const visibleSections = (place: WebPlace) =>
  SECTIONS.filter(isWebSection).filter(
    ({ visible }) => visible?.({ windowLook: false, permissions: false, ...place }) ?? true,
  );

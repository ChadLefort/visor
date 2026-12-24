import * as z from 'zod/mini';

import {
  MEMORY_BUDGET_SETTINGS,
  MEMORY_ENTRY_SETTING,
  MemoryBudgetSchema,
  MemoryEntryLengthSchema,
} from '../agents/memory';
import { ProjectInstructionsLimitSchema } from '../agents/project-instructions';
import { FavoritesSchema, NewTabSectionsSchema } from '../browser/new-tab-choices';
import { SearchEngineIdSchema } from '../browser/search-engine';
import { ReminderSchema } from '../calendar/calendar';
import { CalendarStylesSchema } from '../calendar/calendar-sources';
import { SharedEditorSettingsSchema } from '../code/editor-settings';
import { HomeCardsSchema, HomeUsageCornerSchema } from '../home/home-cards';
import { DEFAULT_JIRA_BOARD, JiraBoardSchema, JiraProjectKeySchema } from '../jira/jira-panel';
import {
  InstanceColorSchema,
  InstanceIconSchema,
  InstanceNameSchema,
  InstanceSchema,
  MAX_INSTANCES,
} from '../link/instances';
import { ThinkingLevelSchema } from '../models/model-options';
import {
  identifier,
  MAX_MODEL_ID_LENGTH,
  ModelReferenceSchema,
  ProviderIdSchema,
} from '../models/model-preferences';
import { RailEntrySchema, ViewIdSchema, VIEWS } from '../navigation/views';
import { BACKEND_PORT, isLoopbackHost, PortSchema, SettingsPortRangeSchema } from '../network';
import { ownKey, pluck } from '../object-keys';
import { webUrl } from '../wire';
import {
  DEFAULT_WORKFLOW,
  WorkflowConfigSchema,
  WorkflowIdSchema,
  WorkflowsSchema,
} from '../workflow/workflow-config';

export const WEB_SEARCH_PROVIDERS = ['brave', 'firecrawl'] as const;

export type WebSearchProvider = (typeof WEB_SEARCH_PROVIDERS)[number];

export const WEB_FETCH_PROVIDERS = ['firecrawl', 'direct'] as const;

export type WebFetchProvider = (typeof WEB_FETCH_PROVIDERS)[number];

export const WEB_SEARCH_PROVIDER_LABELS: Record<WebSearchProvider, string> = {
  brave: 'Brave',
  firecrawl: 'Firecrawl',
};

export const WEB_FETCH_PROVIDER_LABELS: Record<WebFetchProvider, string> = {
  firecrawl: 'Firecrawl',
  direct: 'Direct',
};

export const WEB_PROVIDER_AUTOMATIC = {
  label: 'Automatic',
  search: 'Automatic uses Brave, then Firecrawl.',
  fetch: 'Automatic tries Firecrawl, then reads the page directly.',
};

export const PROMPT_CACHES = ['5m', '1h'] as const;

export type PromptCache = (typeof PROMPT_CACHES)[number];

export const PROMPT_CACHE_LABELS: Record<PromptCache, string> = {
  '5m': '5 minutes',
  '1h': '1 hour',
};

export const DEFAULT_PROMPT_CACHE: PromptCache = '1h';

export const GITHUB_REPOSITORIES = ['mine', 'organizations'] as const;

export type GithubRepositories = (typeof GITHUB_REPOSITORIES)[number];

const SETUP_FILES = [
  '.env',
  '.env.local',
  '.env.playwright',
  '.env.agent.local',
  'AGENTS.md',
  'CLAUDE.md',
] as const;

export const MAX_SETTING_TEXT = 4096;

export const JIRA_INTERVAL_MS = { min: 15_000, max: 86_400_000 } as const;

export const CHAT_RETENTION_DAYS = { min: 0, max: 3650 } as const;

export const MAX_AUTOMATIC_SPEND_CAP = 10_000;

export const MAX_HOST = 253;

const TextSchema = z.string().check(
  z.minLength(1),
  z.maxLength(MAX_SETTING_TEXT),
  z.refine((value) => !/\p{Cc}/u.test(value)),
);

export const SettingPathSchema = TextSchema.check(
  z.startsWith('/', 'Workspace and skill paths must be absolute.'),
);

const webOrigin =
  ({ loopback = false, allowSlash = false } = {}) =>
  (value: string) => {
    const url = webUrl(value);

    return Boolean(
      url &&
      (url.origin === value || (allowSlash && `${url.origin}/` === value)) &&
      (!loopback || isLoopbackHost(url.hostname)),
    );
  };

const integer = (min: number, max: number) => {
  const range = `Use a whole number from ${min} to ${max}.`;

  return z.int(range).check(z.gte(min, range), z.lte(max, range));
};

const uniqueList = <Item extends z.ZodMiniType>(schema: Item, max: number) =>
  z.pipe(
    z.array(schema).check(z.maxLength(max)),
    z.transform((values) => [...new Set(values)]),
  );

const memoryBudget = {
  schema: z.optional(MemoryBudgetSchema),
  restart: 'live',
} as const;

const NamesSchema = uniqueList(z.string().check(z.regex(/^[\w.:-]{1,100}$/)), 100);

export const SETTINGS = {
  workflowDefaultMode: { schema: z.enum(['manual', 'auto']), default: 'manual', restart: 'live' },
  workflow: { schema: WorkflowConfigSchema, default: DEFAULT_WORKFLOW, restart: 'live' },
  workflows: { schema: z.optional(WorkflowsSchema), restart: 'live' },
  /**
   * Lets a conversation split its work into runs and bring it back together. Off, every workflow
   * runs without its split lane, and Settings doesn't show it.
   */
  orchestrator: { schema: z.optional(z.boolean()), restart: 'live' },
  host: {
    schema: TextSchema.check(
      z.maxLength(MAX_HOST),
      z.refine(
        (value) =>
          /^[a-zA-Z0-9](?:[a-zA-Z0-9.-]{0,251}[a-zA-Z0-9])?$/.test(value) ||
          z.safeParse(z.ipv6(), value.replace(/%[a-zA-Z0-9_.-]+$/, '')).success,
      ),
    ),
    default: '127.0.0.1',
    restart: 'required',
  },
  port: { schema: PortSchema, default: BACKEND_PORT, restart: 'required' },
  origin: {
    schema: TextSchema.check(z.refine(webOrigin())),
    default: `http://127.0.0.1:${BACKEND_PORT}`,
    restart: 'required',
  },
  /**
   * The projects each Jira project key's tickets work in. A ticket starts in the first, and its
   * agent may move it to another before its worktree exists. A key with none starts no tickets.
   */
  jiraProjects: {
    schema: z.optional(
      z.record(
        JiraProjectKeySchema,
        z.array(SettingPathSchema).check(z.minLength(1), z.maxLength(20)),
      ),
    ),
    restart: 'live',
  },
  /**
   * The workflow each Jira project key's tickets follow, whatever their project's own says. A key
   * with none follows the default.
   */
  jiraWorkflows: {
    schema: z.optional(z.record(JiraProjectKeySchema, WorkflowIdSchema)),
    restart: 'live',
  },
  skillsRoot: { schema: SettingPathSchema, restart: 'live' },
  /**
   * Where this instance may clone a repository it hasn't got, for a run another linked instance
   * starts here. Unset, it clones nothing. Only this instance's owner sets it; it isn't shared.
   */
  cloneFolder: { schema: z.optional(SettingPathSchema), restart: 'live' },
  /** Lets a linked instance's chat, open in this computer's desktop window, use its browser pane. */
  linkedBrowserPane: { schema: z.optional(z.boolean()), restart: 'live' },
  vmsUseInstances: { schema: z.optional(z.boolean()), restart: 'live' },
  agentsRoot: { schema: SettingPathSchema, restart: 'live' },
  provider: { schema: z.optional(ProviderIdSchema), restart: 'live' },
  model: { schema: z.optional(identifier(MAX_MODEL_ID_LENGTH)), restart: 'live' },
  thinkingLevel: { schema: z.optional(ThinkingLevelSchema), restart: 'live' },
  fastMode: { schema: z.optional(z.boolean()), restart: 'live' },
  /** How long a conversation's prompt stays cached between turns; unset keeps it an hour. */
  promptCache: { schema: z.optional(z.enum(PROMPT_CACHES)), restart: 'live' },
  summarizeEarly: { schema: z.optional(z.boolean()), restart: 'live' },
  gitCommitModel: { schema: z.optional(ModelReferenceSchema), restart: 'live' },
  /** False on a fresh install until its owner finishes setup. */
  setupComplete: { schema: z.optional(z.boolean()), restart: 'live' },
  /** Set while the owner reruns setup from Settings, which keeps their choice about model work. */
  setupRerun: { schema: z.optional(z.boolean()), restart: 'live' },
  jiraEnabled: { schema: z.boolean(), default: false, restart: 'required' },
  jiraIntervalMs: {
    schema: integer(JIRA_INTERVAL_MS.min, JIRA_INTERVAL_MS.max),
    default: 60_000,
    restart: 'required',
  },
  jiraBoard: { schema: JiraBoardSchema, default: DEFAULT_JIRA_BOARD, restart: 'live' },
  /** Other boards opened on a device, with their mappings; their projects link tickets too. */
  jiraBoards: {
    schema: z.optional(z.array(JiraBoardSchema).check(z.maxLength(20))),
    restart: 'live',
  },
  /** Days a chat without a project, like a cron run or a Discord DM, stays after its last message; 0 keeps them. */
  botChatRetentionDays: {
    schema: integer(CHAT_RETENTION_DAYS.min, CHAT_RETENTION_DAYS.max),
    default: 2,
    restart: 'live',
  },
  /** Days a project chat stays after its last message; 0 keeps them. */
  projectChatRetentionDays: {
    schema: integer(CHAT_RETENTION_DAYS.min, CHAT_RETENTION_DAYS.max),
    default: 30,
    restart: 'live',
  },
  /** Scheduled cron runs and heartbeat checks skip while set; Run now and Check now still run. */
  automaticRunsPaused: { schema: z.optional(z.boolean()), restart: 'live' },
  /** US dollars that a day's cron and heartbeat chats may spend before scheduled runs skip. */
  automaticSpendCap: {
    schema: z.optional(
      z
        .number('Use an amount in dollars.')
        .check(z.gt(0, 'Use more than $0.'), z.lte(MAX_AUTOMATIC_SPEND_CAP)),
    ),
    restart: 'live',
  },
  chromeEndpoint: {
    schema: z.optional(
      z
        .pipe(
          TextSchema,
          z.transform((value) => URL.parse(value)?.href ?? value),
        )
        .check(
          z.refine(
            webOrigin({ loopback: true, allowSlash: true }),
            'Chrome endpoint must be a loopback HTTP origin without credentials.',
          ),
        ),
    ),
    restart: 'required',
  },
  managedPortRange: {
    schema: z.optional(SettingsPortRangeSchema),
    default: { min: 45_000, max: 45_999 },
    restart: 'live',
  },
  /** Tools the agent is not offered. Required workflow tools stay on. */
  disabledTools: { schema: z.optional(NamesSchema), restart: 'live' },
  disabledSkills: { schema: z.optional(NamesSchema), restart: 'live' },
  /** Skills the app carries that the owner unchecked in setup, so setup doesn't install them. */
  declinedSkills: { schema: z.optional(NamesSchema), restart: 'live' },
  /** MCP servers from Pi's `mcp.json` that stay disconnected. */
  disabledMcpServers: { schema: z.optional(NamesSchema), restart: 'live' },
  /** Which service `web_search` uses; unset tries Brave, then Firecrawl. */
  webSearchProvider: { schema: z.optional(z.enum(WEB_SEARCH_PROVIDERS)), restart: 'live' },
  /** How `web_fetch` reads pages; unset tries Firecrawl, then a direct fetch. */
  webFetchProvider: { schema: z.optional(z.enum(WEB_FETCH_PROVIDERS)), restart: 'live' },
  instanceName: { schema: z.optional(InstanceNameSchema), restart: 'live' },
  /** Its badge color in the switcher; unset picks one from the name. */
  instanceColor: { schema: z.optional(InstanceColorSchema), restart: 'live' },
  /** Its badge picture in the switcher; unset shows the name's first letter. */
  instanceIcon: { schema: z.optional(InstanceIconSchema), restart: 'live' },
  instances: {
    schema: z.optional(z.array(InstanceSchema).check(z.maxLength(MAX_INSTANCES))),
    restart: 'live',
  },
  /** Whose repositories the GitHub page shows: the owner's own or their organizations'. Unset shows both. */
  githubRepositories: { schema: z.optional(z.enum(GITHUB_REPOSITORIES)), restart: 'live' },
  managedSetupFiles: {
    schema: z.optional(uniqueList(z.enum(SETUP_FILES), SETUP_FILES.length)),
    default: [],
    restart: 'live',
  },
  /** How long before an event Visor reminds the owner, unless the event says; unset is 15 minutes. */
  eventReminder: { schema: z.optional(ReminderSchema), restart: 'live' },
  /** False stops notifications for calendar events on every device; Needs you still lists them. */
  eventNotifications: { schema: z.optional(z.boolean()), restart: 'live' },
  /** False stops notifications for due todos on every device; Needs you still lists them. */
  todoNotifications: { schema: z.optional(z.boolean()), restart: 'live' },
  /** Calendars kept out of Calendar, Needs you and reminders, by key, like `google:team@…`. */
  hiddenCalendars: {
    schema: z.optional(
      z.array(z.string().check(z.minLength(1), z.maxLength(600))).check(z.maxLength(200)),
    ),
    restart: 'live',
  },
  /** Each calendar's own color and icon, by key; unset ones are picked from the calendar. */
  calendarStyles: { schema: z.optional(CalendarStylesSchema), restart: 'live' },
  /** Where new events go: `pi`, unset, or a writable Google calendar's key. */
  newEventCalendar: {
    schema: z.optional(z.string().check(z.minLength(1), z.maxLength(600))),
    restart: 'live',
  },
  sidebarOrder: {
    schema: z.optional(z.array(RailEntrySchema).check(z.maxLength(VIEWS.length * 2))),
    restart: 'live',
  },
  homeCards: { schema: z.optional(HomeCardsSchema), restart: 'live' },
  homeUsage: { schema: z.optional(HomeUsageCornerSchema), restart: 'live' },
  searchEngine: { schema: z.optional(SearchEngineIdSchema), restart: 'live' },
  newTabSections: { schema: z.optional(NewTabSectionsSchema), restart: 'live' },
  browserFavorites: { schema: z.optional(FavoritesSchema), restart: 'live' },
  showThinking: { schema: z.optional(z.boolean()), restart: 'live' },
  /** The in-app Code editor's settings, for every device and every editor already open. */
  editor: { schema: z.optional(SharedEditorSettingsSchema), restart: 'live' },
  /** Sends crash and error reports to Sentry. Unset is off, and it's this machine's choice alone. */
  errorReports: { schema: z.optional(z.boolean()), restart: 'live' },
  /** False stops asking GitHub whether a newer Visor is out. */
  releaseCheck: { schema: z.optional(z.boolean()), restart: 'live' },
  [MEMORY_BUDGET_SETTINGS.memory]: memoryBudget,
  [MEMORY_BUDGET_SETTINGS.user]: memoryBudget,
  [MEMORY_BUDGET_SETTINGS.project]: memoryBudget,
  [MEMORY_BUDGET_SETTINGS.soul]: memoryBudget,
  [MEMORY_ENTRY_SETTING]: { schema: z.optional(MemoryEntryLengthSchema), restart: 'live' },
  projectInstructionsLimit: {
    schema: z.optional(ProjectInstructionsLimitSchema),
    restart: 'live',
  },
  /** Views turned off: out of the rail, palette, Mac menu and Needs you. */
  sidebarOff: {
    schema: z.optional(uniqueList(ViewIdSchema, VIEWS.length)),
    restart: 'live',
  },
} satisfies Record<
  string,
  {
    schema: z.ZodMiniType;
    default?: unknown;
    restart: 'required' | 'live';
  }
>;

const settingsShape = pluck(SETTINGS, 'schema');

export const SettingsValuesSchema = z.strictObject(settingsShape);

export type SettingsValues = z.infer<typeof SettingsValuesSchema>;

// oxlint-disable-next-line visor/comments -- saving one refetches calendars elsewhere
/** The settings the calendar's sources read, so saving one reads its calendars again. */
export const CALENDAR_SETTING_KEYS = [
  'eventReminder',
  'hiddenCalendars',
  'calendarStyles',
  'newEventCalendar',
] as const satisfies readonly (keyof SettingsValues)[];

export type SettingId = keyof typeof SETTINGS;

export const settingsDefaults = () =>
  Object.fromEntries(
    Object.entries(SETTINGS).flatMap(([id, field]) =>
      'default' in field ? [[id, structuredClone(field.default)]] : [],
    ),
  );

export const restartSettings = (values: SettingsValues) =>
  Object.fromEntries(
    Object.entries(values).filter(([key]) => {
      const setting = ownKey(SETTINGS, key);

      return setting !== undefined && SETTINGS[setting].restart === 'required';
    }),
  );

const RevisionSchema = integer(1, Number.MAX_SAFE_INTEGER);

export const SettingsSnapshotSchema = z
  .strictObject({
    settings: SettingsValuesSchema,
    revision: RevisionSchema,
    activeRevision: RevisionSchema,
    restartRequired: z.boolean(),
    sharing: z.boolean(),
  })
  .check(z.refine(({ revision, activeRevision }) => activeRevision <= revision));

export type SettingsSnapshot = z.infer<typeof SettingsSnapshotSchema>;

export const SettingsUpdateSchema = z.strictObject({
  revision: RevisionSchema,
  settings: SettingsValuesSchema,
});

export type SettingsUpdate = z.infer<typeof SettingsUpdateSchema>;

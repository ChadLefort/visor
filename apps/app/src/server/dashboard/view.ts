import { BACKGROUND_CONTEXT } from '@earendil-works/chord/context';
import type { Conversation, Harness } from '@earendil-works/pi-durable';
import { withCompletionView } from '@visor/shared/completion-views';
import type { Cron } from '@visor/shared/crons';
import type { Dashboard } from '@visor/shared/dashboard';
import type { HeldReminders } from '@visor/shared/needs-you-calendar';
import type { SettingsValues } from '@visor/shared/settings';
import { isChat, type Ticket } from '@visor/shared/types';
import { workflowLookup } from '@visor/shared/workflow-config';

import { readAppearance } from '@/server/appearance/appearance';
import type { OwnerPrincipal } from '@/server/auth/principal';
import { type Beszel } from '@/server/beszel/service';
import { type DesktopBrowsers } from '@/server/browser/desktop';
import { type RelayedPanes } from '@/server/browser/relay/client';
import { memoPromise } from '@/server/cache/promises';
import { aroundToday, type CalendarSourcesReader } from '@/server/calendar/sources';
import { type ProjectActions } from '@/server/chats/projects';
import { readSurfaceReplies, withSurfaceReply } from '@/server/chats/surface-replies';
import { type CronActions } from '@/server/crons/actions';
import { type DashboardReuse, readDashboardBoard } from '@/server/dashboard/board';
import { type DiscordService } from '@/server/discord/service';
import { HeartbeatDoc } from '@/server/heartbeat/documents';
import { type HomeAssistantConfigStore } from '@/server/home-assistant/config';
import { type HomeAssistant } from '@/server/home-assistant/runtime';
import { type Integrations } from '@/server/integrations/runtime';
import { JiraDoc } from '@/server/jira/jira';
import { readKeybindings, readVim } from '@/server/keybindings/keybindings';
import { readLocalTasks } from '@/server/local-tasks/read';
import { MemoryDoc } from '@/server/memory/documents';
import {
  createModelAvailability,
  liveFallbacks,
  readModelAvailability,
} from '@/server/models/model-availability';
import { readClearedNotices, readCompletionViews } from '@/server/notices/cleared';
import { readNeedDismissals } from '@/server/notices/need-dismissals';
import { livePins, readPins } from '@/server/pins/pins';
import { type CommitCounts, conversationCache } from '@/server/runtime/commits';
import type { Config } from '@/server/runtime/config';
import type { FeatureContext } from '@/server/runtime/feature-context';
import { type Scripts } from '@/server/scripts/scripts';
import { type ReadSettings } from '@/server/settings/repository';
import { speechReadiness } from '@/server/speech/actions';
import { type Speech } from '@/server/speech/speech';
import { dashboardTodos } from '@/server/todos/actions';
import { TodoListDoc } from '@/server/todos/documents';

const context = BACKGROUND_CONTEXT;

/** Everything the dashboard shows comes from these. */
type DashboardSources = {
  config: Config;
  harness: Harness;
  root: Conversation;
  late: FeatureContext;
  readSettings: ReadSettings;
  options: { owner?: OwnerPrincipal };
  tools: { desktopBrowsers: DesktopBrowsers; relayedPanes: RelayedPanes };
  crons: Pick<CronActions, 'listCrons'>;
  scripts: Pick<Scripts, 'list' | 'folder'>;
  speech: Speech;
  calendarSources: Pick<CalendarSourcesReader, 'glance'>;
  integrations: Pick<Integrations, 'jiraView'>;
  discord: Pick<DiscordService, 'status'>;
  homeAssistant: Pick<HomeAssistant, 'status'>;
  /** Beszel's systems that are down and disks that are full, from its last read. */
  beszel: Pick<Beszel, 'alerts'>;
  /** Home Assistant's settings, for the model voice chats start on. */
  homeConfig: Pick<HomeAssistantConfigStore, 'read'>;
};

const readDashboardPreferences = async (core: DashboardSources) => {
  const store = core.late;

  const [
    settings,
    pins,
    clearedNotices,
    needDismissals,
    completionViews,
    keybindings,
    vim,
    appearance,
  ] = await Promise.all([
    core.readSettings(),
    readPins(store),
    readClearedNotices(store),
    readNeedDismissals(store),
    readCompletionViews(store),
    readKeybindings(store),
    readVim(store),
    readAppearance(store),
  ]);

  return {
    settings,
    pins,
    clearedNotices,
    needDismissals,
    completionViews,
    keybindings,
    ...(vim === undefined ? {} : { vim }),
    appearance,
  };
};

type ModelRef = { provider: string; modelId: string };

type SavedModels = {
  crons: readonly Pick<Cron, 'id' | 'model'>[];
  heartbeat?: ModelRef;
  voice?: ModelRef;
  /** The memory review's. */
  memory?: ModelRef;
  settings: Pick<SettingsValues, 'provider' | 'model'>;
};

// The model each source would run on now: its own, else the owner's default when Settings names
// one. A cron that's gone is null, so its fallback goes with it.
const savedModel = (
  { crons, heartbeat, voice, memory, settings }: SavedModels,
  source: string,
): ModelRef | null | undefined => {
  const fallback =
    settings.provider && settings.model
      ? { provider: settings.provider, modelId: settings.model }
      : undefined;

  if (source === 'heartbeat') return heartbeat ?? fallback;

  if (source === 'voice') return voice ?? fallback;

  if (source === 'memory') return memory ?? fallback;

  if (!source.startsWith('cron:')) return fallback;

  const cron = crons.find((item) => `cron:${item.id}` === source);

  return cron ? (cron.model ?? fallback) : null;
};

const modelAvailability = async (
  core: DashboardSources,
  saved: Omit<SavedModels, 'heartbeat' | 'voice' | 'memory'>,
) => {
  const [availability, heartbeat, memory] = await Promise.all([
    readModelAvailability(core.late),
    core.harness.snapshot(HeartbeatDoc, core.root.id, context),
    core.harness.snapshot(MemoryDoc, core.root.id, context),
  ]);

  // Home Assistant's settings are read only for a voice fallback to check.
  const home = availability.fallbacks.some((fallback) => fallback.source === 'voice')
    ? await core.homeConfig.read().catch(() => undefined)
    : undefined;

  const models = {
    ...saved,
    heartbeat: heartbeat?.settings?.model,
    voice: home?.model,
    memory: memory?.review.settings?.model,
  };

  const fallbacks = liveFallbacks(availability.fallbacks, (fallback) =>
    // Home Assistant's settings that can't be read leave voice's fallback as it is.
    fallback.source === 'voice' && !home ? undefined : savedModel(models, fallback.source),
  );

  // A cron that's gone, or a source on another model now, is fixed, so its record goes too.
  const fixed = availability.fallbacks.filter((fallback) => !fallbacks.includes(fallback));

  if (fixed.length)
    await createModelAvailability(core.late).forget(fixed.map((fallback) => fallback.source));

  return availability.marks.length || fallbacks.length
    ? { modelAvailability: { marks: availability.marks, fallbacks } }
    : {};
};

// The Jira watch as the dashboard shows it. A ticket continued as a chat is still Visor's, so it
// isn't offered again.
const jiraStatus = (
  core: DashboardSources,
  jira:
    | Partial<Pick<Dashboard['jira'], 'baseline' | 'lastPoll' | 'error' | 'waiting' | 'candidates'>>
    | undefined,
  keys: ReadonlySet<string>,
): Dashboard['jira'] => ({
  enabled: core.config.jiraEnabled,
  baseline: jira?.baseline ?? false,
  lastPoll: jira?.lastPoll,
  error: jira?.error,
  waiting: jira?.waiting,
  candidates: jira?.candidates?.filter((candidate) => !keys.has(candidate.key)),
  panel: Boolean(core.integrations.jiraView),
});

type DashboardReads = {
  reuse: DashboardReuse;
  /** Whether this instance sends its notices on to a linked one that leads. */
  follows?: boolean;
  /** The synced reminders this instance leaves to the leader. */
  held?: HeldReminders;
  /** Picks up what the owner did in the desktop app's browser panes. */
  refreshBrowsers: () => Promise<void>;
};

// The board's rows, an archived one kept while the desktop app has a browser open for it.
const readBoardRows = async (core: DashboardSources, reuse: DashboardReuse) => {
  const workflowOf = workflowLookup(await core.readSettings());
  const { desktopBrowsers, relayedPanes } = core.tools;

  return readDashboardBoard(core.harness, core.root, workflowOf, {
    reuse,
    browsing: (id) => desktopBrowsers.get(id) !== undefined || relayedPanes.get(id) !== undefined,
  });
};

type RowViews = {
  completionViews: Parameters<typeof withCompletionView>[1];
  surfaceReplies: Awaited<ReturnType<typeof readSurfaceReplies>>;
  browsers: DashboardSources['tools'];
};

// Each row as the owner sees it: its answer seen or unread, where it was heard, its browser.
const shownRows = (
  tickets: readonly Ticket[],
  { completionViews, surfaceReplies, browsers }: RowViews,
) =>
  tickets
    .map((ticket) => withSurfaceReply(withCompletionView(ticket, completionViews), surfaceReplies))
    .map((ticket) => {
      const browser =
        browsers.desktopBrowsers.get(ticket.conversationId) ??
        browsers.relayedPanes.get(ticket.conversationId);

      return browser ? { ...ticket, browser } : ticket;
    })
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));

const readDashboard = async (
  core: DashboardSources,
  projects: ProjectActions,
  { reuse, follows = false, held, refreshBrowsers }: DashboardReads,
): Promise<Dashboard> => {
  const { harness, root } = core;
  const { desktopBrowsers, relayedPanes } = core.tools;

  const [
    { board, items: tickets, archived },
    { settings, pins, completionViews, ...preferences },
    [projectList, refusedProjects],
    localTasks,
    { todos, doneTodos },
    crons,
    scripts,
    speech,
    upcoming,
    jira,
    surfaceReplies,
  ] = await Promise.all([
    readBoardRows(core, reuse),
    readDashboardPreferences(core),
    Promise.all([projects.readProjects(), projects.readRefusedProjects()]),
    readLocalTasks(harness, root),
    harness
      .snapshot(TodoListDoc, root.id, context)
      .then((doc) => dashboardTodos(doc, core.options.owner, Date.now())),
    core.crons.listCrons(),
    core.scripts.list(),
    speechReadiness(core.speech, core.late),
    core.calendarSources.glance(aroundToday(Date.now())),
    harness.snapshot(JiraDoc, root.id, context),
    readSurfaceReplies(harness, root, context),
    refreshBrowsers(),
  ]);

  const items = shownRows(tickets, { completionViews, surfaceReplies, browsers: core.tools });

  // Pins and Jira's candidates go by every conversation on the board, archived ones included.
  const keys = new Set(Object.keys(board?.tickets ?? {}));

  return {
    tickets: items.filter((ticket) => !isChat(ticket)),
    chats: items.filter((ticket) => isChat(ticket)),
    archivedCount: archived,
    projects: projectList,
    refusedProjects,
    pins: livePins(pins, { keys, projects: projectList.map((project) => project.path) }),
    ...preferences,
    localTasks,
    todos,
    doneTodos,
    crons,
    ...(await modelAvailability(core, { crons, settings })),
    ...(core.beszel.alerts().length ? { servers: core.beszel.alerts() } : {}),
    upcoming,
    sidebar: { order: settings.sidebarOrder, off: settings.sidebarOff },
    home: { cards: settings.homeCards },
    reminderNotices: {
      events: settings.eventNotifications !== false,
      todos: settings.todoNotifications !== false,
      homeAssistant: !follows,
      ...(held && (held.todos || held.events) ? { held } : {}),
    },
    scripts: { folder: core.scripts.folder, names: scripts },
    speech,
    jira: jiraStatus(core, jira, keys),
    ...(core.discord.status() ? { discord: core.discord.status() } : {}),
    ...(core.homeAssistant.status() ? { homeAssistant: core.homeAssistant.status() } : {}),
    capabilities: {
      chrome:
        Boolean(settings.chromeEndpoint) || desktopBrowsers.available() || relayedPanes.available(),
    },
  };
};

/**
 * How long a dashboard ticket is reused while its conversation has had no commit, as long as a
 * stream goes between full rereads.
 */
const TICKET_REUSE_MS = 5_000;

/** How long one look at Chrome's tabs serves the dashboard reads after it. */
const BROWSER_REFRESH_MS = 2_000;

/** How long linked computers get to say what their panes show, past any one state call's deadline. */
const RELAYED_REFRESH_MS = 15_000;

export const createDashboardReader = (
  core: DashboardSources,
  projects: ProjectActions,
  commits: CommitCounts,
  link: () => Pick<DashboardReads, 'follows' | 'held'>,
) => {
  const reuseTickets = conversationCache<Ticket>(commits, TICKET_REUSE_MS);
  // No age limit: what brings an archived conversation back, a new answer, an error or a decision,
  // is a commit to that conversation itself.
  const checkedArchived = conversationCache<Ticket>(commits, Number.POSITIVE_INFINITY);

  const refreshBrowsers = memoPromise(
    async () => {
      // Linked computers answer in the background, so a sleeping one never holds a read up; the
      // board shows what they last said.
      void core.tools.relayedPanes.refresh(AbortSignal.timeout(RELAYED_REFRESH_MS));
      await core.tools.desktopBrowsers.refresh(AbortSignal.timeout(2000));
    },
    { ttlMs: BROWSER_REFRESH_MS },
  );

  return () =>
    readDashboard(core, projects, {
      reuse: { open: reuseTickets(), archived: checkedArchived() },
      ...link(),
      refreshBrowsers,
    });
};

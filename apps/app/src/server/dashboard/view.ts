import { BACKGROUND_CONTEXT } from '@earendil-works/chord/context';
import type { Conversation, Harness } from '@earendil-works/pi-durable';
import { isChat } from '@visor/shared/chats/ticket';
import type { Ticket } from '@visor/shared/chats/ticket';
import type { Cron } from '@visor/shared/crons/crons';
import { withCompletionView } from '@visor/shared/home/completion-views';
import { settingsDashboardParts } from '@visor/shared/home/dashboard';
import type { Dashboard } from '@visor/shared/home/dashboard';
import type { HeldReminders } from '@visor/shared/needs-you/needs-you-calendar';
import { orderedSections } from '@visor/shared/sections/section-order';
import type { SettingsValues } from '@visor/shared/settings/settings';
import { workflowLookup } from '@visor/shared/workflow/workflow-config';

import type { OwnerPrincipal } from '~/server/auth/principal';
import type { Beszel } from '~/server/beszel/service';
import type { ChatPanes } from '~/server/browser/panes';
import { createPromiseCache, memoPromise, within } from '~/server/cache/promises';
import { aroundToday } from '~/server/calendar/sources';
import type { CalendarSourcesReader } from '~/server/calendar/sources';
import type { ProjectActionsView } from '~/server/chats/project-runtime';
import { readSurfaceReplies, withSurfaceReply } from '~/server/chats/surface-replies';
import type { CronActions } from '~/server/crons/actions';
import { readDashboardBoard } from '~/server/dashboard/board';
import type { DashboardReuse } from '~/server/dashboard/board';
import type { DiscordService } from '~/server/discord/service';
import { HeartbeatDoc } from '~/server/heartbeat/documents';
import type { HomeAssistantConfigStore } from '~/server/home-assistant/config';
import type { HomeAssistant } from '~/server/home-assistant/runtime';
import type { Integrations } from '~/server/integrations/runtime';
import { JiraDoc } from '~/server/jira/jira';
import { readKeybindingPreferences } from '~/server/keybindings/keybindings';
import { readLocalTasks } from '~/server/local-tasks/read';
import { MemoryDoc } from '~/server/memory/documents';
import {
  createModelAvailability,
  liveFallbacks,
  readModelAvailability,
} from '~/server/models/model-availability';
import type { ReleaseCheck } from '~/server/new-release/check';
import { readCompletionViews, readNoticeState } from '~/server/notices/cleared';
import { livePins, readPins } from '~/server/pins/pins';
import { conversationCache } from '~/server/runtime/commits';
import type { CommitCounts } from '~/server/runtime/commits';
import type { Config } from '~/server/runtime/config';
import type { FeatureContext } from '~/server/runtime/feature-context';
import type { Scripts } from '~/server/scripts/scripts';
import { readSectionOrder } from '~/server/sections/sections';
import type { ReadSettings, SettingsRepository } from '~/server/settings/repository';
import { speechReadiness } from '~/server/speech/actions';
import type { Speech } from '~/server/speech/speech';
import { dashboardTodos } from '~/server/todos/actions';
import { TodoListDoc } from '~/server/todos/documents';

const context = BACKGROUND_CONTEXT;

type DashboardSources = {
  config: Config;
  harness: Harness;
  root: Conversation;
  late: FeatureContext;
  readSettings: ReadSettings;
  settings: Pick<SettingsRepository, 'appearance' | 'watch'>;
  options: { owner?: OwnerPrincipal };
  tools: { panes: ChatPanes };
  crons: Pick<CronActions, 'listCrons'>;
  scripts: Pick<Scripts, 'list' | 'folder'>;
  speech: Speech;
  calendarSources: Pick<CalendarSourcesReader, 'glance'>;
  integrations: Pick<Integrations, 'jiraView'>;
  discord: Pick<DiscordService, 'status'>;
  homeAssistant: Pick<HomeAssistant, 'status'>;
  beszel: Pick<Beszel, 'alerts'>;
  homeConfig: Pick<HomeAssistantConfigStore, 'read'>;
  newRelease: Pick<ReleaseCheck, 'current' | 'watch'>;
};

const readDashboardPreferences = async (core: DashboardSources) => {
  const store = core.late;

  const [settings, pins, sectionOrder, notices, keys, appearance] = await Promise.all([
    core.readSettings(),
    readPins(store),
    readSectionOrder(store),
    readNoticeState(store),
    readKeybindingPreferences(store),
    core.settings.appearance.read(),
  ]);

  return {
    settings,
    pins,
    sectionOrder,
    ...notices,
    keybindings: keys.keybindings,
    ...(keys.vim === undefined ? {} : { vim: keys.vim }),
    appearance,
  };
};

type ModelRef = { provider: string; modelId: string };

type SavedModels = {
  crons: readonly Pick<Cron, 'id' | 'model'>[];
  heartbeat?: ModelRef;
  voice?: ModelRef;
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
  availability: Awaited<ReturnType<typeof readModelAvailability>>,
  saved: Omit<SavedModels, 'heartbeat' | 'voice' | 'memory'>,
) => {
  if (!availability.fallbacks.length) {
    return availability.marks.length ? { modelAvailability: availability } : {};
  }

  const [heartbeat, memory] = await Promise.all([
    core.harness.snapshot(HeartbeatDoc, core.root.id, context),
    core.harness.snapshot(MemoryDoc, core.root.id, context),
  ]);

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
    fallback.source === 'voice' && !home ? undefined : savedModel(models, fallback.source),
  );

  // A cron that's gone, or a source on another model now, is fixed, so its record goes too.
  const fixed = availability.fallbacks.filter((fallback) => !fallbacks.includes(fallback));

  if (fixed.length) {
    await createModelAvailability(core.late).forget(fixed.map((fallback) => fallback.source));
  }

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
  panel: Boolean(core.integrations.jiraView()),
});

type KeptElsewhere = { listed: () => Promise<{ open: Ticket[]; archived: Ticket[] }> };

type DashboardReads = {
  reuse: DashboardReuse;
  elsewhere: KeptElsewhere;
  follows?: boolean;
  held?: HeldReminders;
  refreshBrowsers: () => Promise<void>;
};

// The board's rows, an archived one kept while the desktop app has a browser open for it.
const readBoardRows = async (core: DashboardSources, reuse: DashboardReuse) => {
  const workflowOf = workflowLookup(await core.readSettings());
  const { panes } = core.tools;

  return readDashboardBoard(core.harness, core.root, workflowOf, {
    reuse,
    browsing: (id) => panes.get(id) !== undefined,
  });
};

type RowViews = {
  completionViews: Parameters<typeof withCompletionView>[1];
  surfaceReplies: Awaited<ReturnType<typeof readSurfaceReplies>>;
  panes: ChatPanes;
  elsewhere: readonly Ticket[];
};

const shownRows = (
  tickets: readonly Ticket[],
  { completionViews, surfaceReplies, panes, elsewhere }: RowViews,
) =>
  tickets
    .map((ticket) => withSurfaceReply(withCompletionView(ticket, completionViews), surfaceReplies))
    .map((ticket) => {
      const browser = panes.get(ticket.conversationId);

      return browser ? { ...ticket, browser } : ticket;
    })
    .concat(elsewhere)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));

type DashboardProjects = Pick<ProjectActionsView, 'readProjectsWithIcons' | 'readRefusedProjects'>;

const reminderNotices = (
  { eventNotifications, todoNotifications }: SettingsValues,
  { follows, held }: Pick<DashboardReads, 'follows' | 'held'>,
) => ({
  events: eventNotifications !== false,
  todos: todoNotifications !== false,
  homeAssistant: !follows,
  ...(held && (held.todos || held.events) ? { held } : {}),
});

const readDashboard = async (
  core: DashboardSources,
  projects: DashboardProjects,
  { reuse, elsewhere, follows, held, refreshBrowsers }: DashboardReads,
): Promise<Dashboard> => {
  const { harness, root } = core;
  const { panes } = core.tools;

  const [
    { board, items: tickets, archived },
    { settings, pins, sectionOrder, completionViews, ...preferences },
    [projectList, refusedProjects],
    localTasks,
    { todos, doneTodos },
    crons,
    availability,
    scripts,
    speech,
    upcoming,
    jira,
    surfaceReplies,
    listedElsewhere,
  ] = await Promise.all([
    readBoardRows(core, reuse),
    readDashboardPreferences(core),
    Promise.all([projects.readProjectsWithIcons(), projects.readRefusedProjects()]),
    readLocalTasks(harness, root),
    harness
      .snapshot(TodoListDoc, root.id, context)
      .then((doc) => dashboardTodos(doc, core.options.owner, Date.now())),
    core.crons.listCrons(),
    readModelAvailability(core.late),
    core.scripts.list(),
    speechReadiness(core.speech, core.late),
    core.calendarSources.glance(aroundToday(Date.now())),
    harness.snapshot(JiraDoc, root.id, context),
    readSurfaceReplies(harness, root, context),
    elsewhere.listed(),
    within(refreshBrowsers(), BROWSER_WAIT_MS, undefined),
  ]);

  const items = shownRows(tickets, {
    completionViews,
    surfaceReplies,
    panes,
    elsewhere: listedElsewhere.open,
  });

  // Pins and Jira's candidates go by every conversation on the board, archived ones included.
  const keys = new Set(Object.keys(board?.tickets ?? {}));

  for (const { key } of Object.values(listedElsewhere).flat()) keys.add(key);

  return {
    tickets: items.filter((ticket) => !isChat(ticket)),
    chats: items.filter((ticket) => isChat(ticket)),
    archivedCount: archived + listedElsewhere.archived.length,
    projects: projectList,
    refusedProjects,
    pins: livePins(pins, { keys, projects: projectList.map((project) => project.path) }),
    sections: orderedSections(
      items,
      projectList.map((project) => project.path),
      sectionOrder,
    ),
    ...preferences,
    localTasks,
    todos,
    doneTodos,
    crons,
    ...(await modelAvailability(core, availability, { crons, settings })),
    ...(core.beszel.alerts().length ? { servers: core.beszel.alerts() } : {}),
    upcoming,
    ...settingsDashboardParts(settings),
    reminderNotices: reminderNotices(settings, { follows, held }),
    scripts: { folder: core.scripts.folder, names: scripts },
    speech,
    jira: jiraStatus(core, jira, keys),
    ...(core.discord.status() ? { discord: core.discord.status() } : {}),
    ...(core.homeAssistant.status() ? { homeAssistant: core.homeAssistant.status() } : {}),
    capabilities: {
      chrome: Boolean(settings.chromeEndpoint) || panes.available(),
    },
    newRelease: core.newRelease.current(),
  };
};

const BROWSER_REFRESH_MS = 2000;

const BROWSER_WAIT_MS = 150;

const SHARED_READ_MS = 750;

const readDashboardConversations = async (
  core: DashboardSources,
  { reuse, elsewhere }: Pick<DashboardReads, 'reuse' | 'elsewhere'>,
): Promise<Pick<Dashboard, 'tickets' | 'chats'>> => {
  const [{ items: tickets }, completionViews, surfaceReplies, { open }] = await Promise.all([
    readBoardRows(core, reuse),
    readCompletionViews(core.late),
    readSurfaceReplies(core.harness, core.root, context),
    elsewhere.listed(),
  ]);

  const items = shownRows(tickets, {
    completionViews,
    surfaceReplies,
    panes: core.tools.panes,
    elsewhere: open,
  });

  return {
    tickets: items.filter((ticket) => !isChat(ticket)),
    chats: items.filter((ticket) => isChat(ticket)),
  };
};

export const createDashboardReader = (
  core: DashboardSources,
  projects: DashboardProjects,
  commits: CommitCounts,
  elsewhere: KeptElsewhere,
  link: () => Pick<DashboardReads, 'follows' | 'held'>,
) => {
  const reuseTickets = conversationCache<Ticket>(commits);
  const checkedArchived = conversationCache<Ticket>(commits);

  // oxlint-disable-next-line visor/comments -- the one input of a row outside its conversation
  // Work without a plan of its own takes its list of stages from the workflow in Settings.
  core.settings.watch(reuseTickets.clear);

  const refreshBrowsers = memoPromise(core.tools.panes.refresh, { ttlMs: BROWSER_REFRESH_MS });
  const reuse = (): DashboardReuse => ({ open: reuseTickets(), archived: checkedArchived() });

  const conversationReads = createPromiseCache<number, Pick<Dashboard, 'tickets' | 'chats'>>({
    ttlMs: SHARED_READ_MS,
  });

  const read = () =>
    readDashboard(core, projects, {
      reuse: reuse(),
      elsewhere,
      ...link(),
      refreshBrowsers,
    });

  const reads = createPromiseCache<number, Dashboard>({ ttlMs: SHARED_READ_MS });
  const watchers = new Set<() => void>();

  const changed = () => {
    reads.clear();

    for (const watcher of watchers) watcher();
  };

  core.settings.watch(changed);
  core.settings.appearance.watch(changed);
  core.newRelease.watch(changed);

  return {
    read,
    shared: {
      read: () => reads.read(commits.settled, read),
      watch: (watcher: () => void) => {
        watchers.add(watcher);

        return () => watchers.delete(watcher);
      },
    },
    conversations: () =>
      conversationReads.read(commits.settled, () =>
        readDashboardConversations(core, { reuse: reuse(), elsewhere }),
      ),
  };
};

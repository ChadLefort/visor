import * as z from 'zod/mini';

type ViewDefinition = {
  id: string;
  path: `/${string}`;
  /** The top bar's and the Go menu's name for it. */
  title: string;
  /** The rail's name for it, where that differs. */
  railLabel?: string;
  /** What it holds, as Settings, Sidebar describes it. */
  note: string;
  /** Its Go menu item in the Mac app, and that item's default keys. */
  action: `mac.go-${string}`;
  keys: readonly string[];
  /** Always on: Settings, Sidebar can move it but not turn it off. */
  locked?: boolean;
  /** A page of its own, shown where the conversation would be. */
  panel?: boolean;
  /** Left out of the palette's Go to, like Chat, which New chat already opens. */
  paletteless?: boolean;
  /** Only offered where the GitHub CLI or a Jira token is there to read it. */
  needs?: 'gh' | 'jira';
  /** Offered nowhere, and not in Settings, Sidebar, though its page still opens at its address. */
  retired?: boolean;
};

// The Go menu and the palette list them in this order; the rail follows the owner's.
const VIEW_LIST = [
  {
    id: 'chat',
    path: '/chat',
    title: 'Chat',
    railLabel: 'Chats',
    note: 'Conversations without a ticket',
    action: 'mac.go-chat',
    keys: ['Mod+1'],
    locked: true,
    paletteless: true,
  },
  {
    id: 'projects',
    path: '/projects',
    title: 'Projects',
    note: 'Chats in a repository',
    action: 'mac.go-projects',
    keys: ['Mod+2'],
  },
  {
    id: 'conversation',
    path: '/development',
    title: 'Development',
    note: 'Tickets and their runs',
    action: 'mac.go-development',
    keys: ['Mod+3'],
    locked: true,
  },
  {
    id: 'board',
    path: '/board',
    title: 'Board',
    note: 'Work in lanes',
    action: 'mac.go-board',
    keys: ['Mod+4'],
    retired: true,
  },
  {
    id: 'todos',
    path: '/todos',
    title: 'To-dos',
    note: 'Your list and its reminders',
    action: 'mac.go-todos',
    keys: [],
    panel: true,
  },
  {
    id: 'calendar',
    path: '/calendar',
    title: 'Calendar',
    note: 'Events and their reminders',
    action: 'mac.go-calendar',
    keys: [],
    panel: true,
  },
  {
    id: 'code',
    path: '/code',
    title: 'Code',
    note: 'Files, Git and the editor',
    action: 'mac.go-code',
    keys: ['Mod+5'],
    panel: true,
  },
  {
    id: 'github',
    path: '/github',
    title: 'GitHub',
    note: 'Pull requests and checks',
    action: 'mac.go-github',
    keys: ['Mod+6'],
    panel: true,
    needs: 'gh',
  },
  {
    id: 'jira',
    path: '/jira',
    title: 'Jira',
    note: 'The team board',
    action: 'mac.go-jira',
    keys: ['Mod+7'],
    panel: true,
    needs: 'jira',
  },
  {
    id: 'bot',
    path: '/bot',
    title: 'Bot',
    note: 'Heartbeat, memory and connectors',
    action: 'mac.go-bot',
    keys: ['Mod+8'],
    panel: true,
  },
  {
    id: 'servers',
    path: '/servers',
    title: 'Servers',
    note: "Beszel's systems and their charts",
    action: 'mac.go-servers',
    keys: [],
    panel: true,
  },
  {
    id: 'usage',
    path: '/usage',
    title: 'Usage',
    note: 'AI plan limits',
    action: 'mac.go-usage',
    keys: ['Mod+9'],
    panel: true,
  },
] as const satisfies readonly ViewDefinition[];

type ViewEntry = (typeof VIEW_LIST)[number];

export type ViewId = ViewEntry['id'];

export type GoAction = ViewEntry['action'];

export type View = Omit<ViewDefinition, 'id' | 'path' | 'action'> & {
  id: ViewId;
  path: ViewEntry['path'];
  action: GoAction;
};

/** Every workspace view. The rail, palette, Mac menu, its keys and Settings, Sidebar read this. */
export const VIEWS: readonly View[] = VIEW_LIST;

export const DIVIDER = 'divider';

export type RailEntry = ViewId | typeof DIVIDER;

export const ViewIdSchema = z.enum(VIEW_LIST.map(({ id }) => id));
export const RailEntrySchema = z.enum([...VIEW_LIST.map(({ id }) => id), DIVIDER]);

/** The rail as it came, before the owner arranged it. */
export const DEFAULT_RAIL: readonly RailEntry[] = [
  'chat',
  'bot',
  DIVIDER,
  'conversation',
  'todos',
  'calendar',
  'jira',
  DIVIDER,
  'projects',
  'code',
  'github',
  DIVIDER,
  'servers',
  'usage',
];

export const viewById = (id: ViewId) => VIEWS.find((view) => view.id === id) ?? VIEWS[0];

/** The owner's arrangement from Settings, Sidebar: the rail's order and the views turned off. */
export type SidebarLayout = { order?: RailEntry[]; off: ViewId[] };

export const isRailEntry = (value: string): value is RailEntry =>
  z.safeParse(RailEntrySchema, value).success;

export const isViewId = (value: string): value is ViewId =>
  z.safeParse(ViewIdSchema, value).success;

/** Reads the dashboard's copy, leaving out what this build doesn't know, so none of it hides the rail. */
export const sidebarLayout = (value?: {
  order?: readonly string[];
  off?: readonly string[];
}): SidebarLayout => ({
  order: value?.order?.filter(isRailEntry),
  off: value?.off?.filter(isViewId) ?? [],
});

/**
 * The owner's rail order, each view once, with any it doesn't list, like a new one, at the end, and
 * none that's retired.
 */
export const railOrder = (order: readonly RailEntry[] = DEFAULT_RAIL): RailEntry[] => {
  const listed = order.filter(
    (entry, index) =>
      entry === DIVIDER || (order.indexOf(entry) === index && !viewById(entry).retired),
  );

  return [
    ...listed,
    ...VIEWS.flatMap(({ id, retired }) => (retired || listed.includes(id) ? [] : [id])),
  ];
};

/**
 * Whether the owner left a view on in Settings, Sidebar. Development and Chats always are, and a
 * retired view, which has no switch left, always opens at its address.
 */
export const viewOn = (id: ViewId, off: readonly ViewId[] = []) => {
  const { locked, retired } = viewById(id);

  return Boolean(locked || retired) || !off.includes(id);
};

/** The Go menu keys no menu offers, which leave with their views: those turned off or retired. */
export const offActions = (off: readonly ViewId[]): ReadonlySet<string> =>
  new Set(
    VIEWS.flatMap(({ id, action, retired }) => (retired || !viewOn(id, off) ? [action] : [])),
  );

/** Every view a menu could offer, before the page says which are on: all but the retired. */
export const offeredViews = (): ViewId[] =>
  VIEWS.flatMap(({ id, retired }) => (retired ? [] : [id]));

export type ViewAvailability = { off?: readonly ViewId[]; gh: boolean; jira: boolean };

/** Whether a view is offered: on, not retired, with what it reads there. */
export const viewShown = (view: View, { off, gh, jira }: ViewAvailability) =>
  !view.retired &&
  viewOn(view.id, off) &&
  (view.needs !== 'gh' || gh) &&
  (view.needs !== 'jira' || jira);

/** The rail's groups between dividers, without the views left out or a group left empty. */
export const railGroups = (
  order: readonly RailEntry[] | undefined,
  shown: (view: View) => boolean,
) => {
  const groups: View[][] = [[]];

  for (const entry of railOrder(order)) {
    const view = entry === DIVIDER ? undefined : viewById(entry);

    if (!view) groups.push([]);
    else if (shown(view)) groups.at(-1)?.push(view);
  }

  return groups.filter((group) => group.length > 0);
};

/** The Go to views in the palette, in menu order. */
export const paletteViews = (shown: (view: View) => boolean) =>
  VIEWS.filter((view) => !view.paletteless && shown(view));

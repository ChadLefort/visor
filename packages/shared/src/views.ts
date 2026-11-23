import * as z from 'zod/mini';

type PlaceDefinition = {
  id: string;
  /** The top bar's and the Go menu's name for it. */
  title: string;
  /** The rail's name for it, where that differs. */
  railLabel?: string;
  /** What it holds, as Settings, Sidebar describes it. */
  note: string;
  /** Always on: Settings, Sidebar can move it but not turn it off. */
  locked?: boolean;
  /** Only offered where the GitHub CLI or a Jira token is there to read it. */
  needs?: 'gh' | 'jira';
  /** Only the iPhone app has it, so the web leaves it out. */
  phone?: true;
};

type ViewDefinition = PlaceDefinition & {
  path: `/${string}`;
  /** Its Go menu item in the Mac app, and that item's default keys. */
  action: `mac.go-${string}`;
  keys: readonly string[];
  /** A page of its own, shown where the conversation would be. */
  panel?: boolean;
  /** Left out of the palette's Go to, like Chat, which New chat already opens. */
  paletteless?: boolean;
};

type PhonePlaceDefinition = PlaceDefinition & { phone: true };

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
    id: 'todos',
    path: '/todos',
    title: 'Todos',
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
  { id: 'terminal', title: 'Terminal', note: 'Shells and Rex', phone: true },
  { id: 'sites', title: 'Browser', note: 'Dev servers and web pages', phone: true },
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
] as const satisfies readonly (ViewDefinition | PhonePlaceDefinition)[];

type PlaceEntry = (typeof VIEW_LIST)[number];

type ViewEntry = Exclude<PlaceEntry, { phone: true }>;

export type PlaceId = PlaceEntry['id'];

/** A rail entry on any client: a workspace view, or a place only the iPhone app has. */
export type Place = Omit<PlaceDefinition, 'id'> & { id: PlaceId };

/** Every rail entry in menu order, the iPhone app's own places among them. */
export const PLACES: readonly Place[] = VIEW_LIST;

export type ViewId = ViewEntry['id'];

export type GoAction = ViewEntry['action'];

export type View = Omit<ViewDefinition, 'id' | 'path' | 'action'> & {
  id: ViewId;
  path: ViewEntry['path'];
  action: GoAction;
};

/** Every workspace view. The rail, palette, Mac menu, its keys and Settings, Sidebar read this. */
export const VIEWS: readonly View[] = VIEW_LIST.filter(
  (entry): entry is ViewEntry => !('phone' in entry),
);

export const DIVIDER = 'divider';

export type RailEntry = ViewId | typeof DIVIDER;

export const ViewIdSchema = z.enum(VIEWS.map(({ id }) => id));
export const RailEntrySchema = z.enum([...VIEWS.map(({ id }) => id), DIVIDER]);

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
 * The owner's order, each entry once, with any it doesn't list, like a new one, right after the
 * nearest one before it in menu order, or first when none is.
 */
const arrange = <I extends string>(order: readonly string[], ids: readonly I[]) => {
  const arranged = order.filter(
    (entry, index): entry is I | typeof DIVIDER =>
      entry === DIVIDER || (ids.some((id) => id === entry) && order.indexOf(entry) === index),
  );

  ids.forEach((id, index) => {
    if (arranged.includes(id)) return;

    const before = ids.slice(0, index).findLast((earlier) => arranged.includes(earlier));

    arranged.splice(before === undefined ? 0 : arranged.indexOf(before) + 1, 0, id);
  });

  return arranged;
};

/** The owner's rail order of the web's views. */
export const railOrder = (order: readonly RailEntry[] = DEFAULT_RAIL): RailEntry[] =>
  arrange(
    order,
    VIEWS.map(({ id }) => id),
  );

const isOn = (place: Place, off: readonly string[]) =>
  Boolean(place.locked) || !off.includes(place.id);

/** Whether the owner left a view on in Settings, Sidebar. Development and Chats always are. */
export const viewOn = (id: ViewId, off: readonly ViewId[] = []) => isOn(viewById(id), off);

/** The Go menu keys no menu offers, which leave with the views turned off. */
export const offActions = (off: readonly ViewId[]): ReadonlySet<string> =>
  new Set(VIEWS.flatMap(({ id, action }) => (viewOn(id, off) ? [] : [action])));

/** Every view a menu could offer, before the page says which are on. */
export const offeredViews = (): ViewId[] => VIEWS.map(({ id }) => id);

export type ViewAvailability = { off?: readonly ViewId[]; gh: boolean; jira: boolean };

/** Whether a view is offered: on, with what it reads there. */
export const viewShown = (view: Place, { off = [], gh, jira }: ViewAvailability) =>
  isOn(view, off) && (view.needs !== 'gh' || gh) && (view.needs !== 'jira' || jira);

/**
 * The rail's groups between dividers, without the places left out or a group left empty: the web
 * passes `VIEWS`, and the iPhone app's port of this reads `PLACES`.
 */
export const railGroups = <P extends Place>(
  order: readonly string[] | undefined,
  shown: (place: P) => boolean,
  places: readonly P[],
) => {
  const groups: P[][] = [[]];

  const arranged = arrange(
    order ?? DEFAULT_RAIL,
    places.map(({ id }) => id),
  );

  for (const entry of arranged) {
    const place = places.find(({ id }) => id === entry);

    if (!place) groups.push([]);
    else if (shown(place)) groups.at(-1)?.push(place);
  }

  return groups.filter((group) => group.length > 0);
};

/** The Go to views in the palette, in menu order. */
export const paletteViews = (shown: (view: View) => boolean) =>
  VIEWS.filter((view) => !view.paletteless && shown(view));

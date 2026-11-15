// The pages the shift group measures, the parts of each it follows from the loading state to the
// loaded one, and how much layout shift each may show.

/** A part's selector, or the skeleton's and the content's when the content replaces a bone. */
export type Part = string | { loading: string; loaded: string };

export type Size = {
  name: 'wide' | 'laptop' | 'phone';
  width: number;
  height: number;
  phone: boolean;
};

export const SIZES: readonly Size[] = [
  { name: 'wide', width: 2576, height: 1408, phone: false },
  { name: 'laptop', width: 1440, height: 900, phone: false },
  { name: 'phone', width: 390, height: 844, phone: true },
];

/**
 * A first visit opens a page with empty storage. A return visit opens it again in the same browser
 * after one visit with nothing held, so the shapes the app remembers, like a list's length or which
 * sections were open, are there as they are for an owner coming back.
 */
export type Visit = 'first' | 'return';

export const VISITS: readonly Visit[] = ['first', 'return'];

type Budget = Record<Size['name'], number>;

type DemoKeys = { chats: { key: string }[]; projects?: { path: string }[] };

type PageDefinition = Omit<ShiftPage, 'budget'>;

export type ShiftPage = {
  /** Its name in the bench's metrics, the report and the screenshots' names. */
  name: string;
  /** Its path, or how to find one in the demo's dashboard for a key the demo makes up. */
  path: string | ((dashboard: DemoKeys) => string | undefined);
  /** The reads held back to show the loading state, by path; every API read by default. */
  hold?: RegExp;
  /** Shown once the page's loading state is up; the app's shell by default. */
  ready?: string;
  parts: Record<string, Part>;
  /** The rows the skeleton draws and the rows the content has, counted in each state. */
  rows?: { loading: string; loaded: string };
  /** The most layout shift the page may show on each visit at each size, whatever the baseline holds. */
  budget: Record<Visit, Budget>;
};

/** Each of the first `count` children of `root` as a part, so a skeleton's blocks pair with the content's. */
const blocks = (root: string, count: number) =>
  Object.fromEntries(
    Array.from({ length: count }, (_, index) => [
      `block ${index + 1}`,
      `${root} > :nth-child(${index + 1})`,
    ]),
  );

const nth = (name: string, selector: string, count: number) =>
  Object.fromEntries(
    Array.from({ length: count }, (_, index) => [`${name} ${index + 1}`, `${selector}@${index}`]),
  );

// Each of the first three columns' first card, which its bone stands in for.
const BOARD_CARDS = Object.fromEntries(
  [1, 2, 3].map((column) => [
    `card ${column}`,
    `.board-column:nth-child(${column}) .board-card-list > :first-child`,
  ]),
);

const same = (selector: string) => ({ loading: selector, loaded: selector });

// The workspace around every view: the rail, the top bar and the sidebar.
const SHELL = {
  rail: 'nav.workspace-views',
  'rail last': 'nav.workspace-views > :last-child',
  'rail foot': '.sidebar-rail > :last-child',
  'top title': '.topbar .breadcrumbs',
  'chip runs': '.workspace-summary > :nth-child(1)',
  'chip needs': '.workspace-summary > :nth-child(2)',
  'top actions': '.topbar-actions',
  'side needs': '.sidebar-priority',
  'side lists': '.sidebar-route-content',
  ...nth('side head', '.sidebar-work-list .ticket-heading', 3),
};

const PAGE_HEADER = {
  header: '.page-header',
  title: '.page-title',
  actions: '.page-actions',
  tabs: '.page-tabs',
  toolbar: '.page-toolbar',
};

const CONVERSATION = {
  'run title': '.run-header h1',
  'run links': '.ticket-links',
  lifecycle: '.lifecycle',
  'panel heading': '.conversation-panel .panel-heading',
  timeline: '.timeline-region',
  composer: '.conversation-bottom',
  details: '.evidence-panel',
};

const BOT = {
  facts: '.bot-facts',
  'fact 3': '.bot-facts > :nth-child(3)',
  tabs: '.bot-tabs',
  'tab last': '.bot-tabs > :last-child',
  'panel heading': '.bot-panel-heading',
  ...blocks('.bot-panel', 4),
};

const SETTINGS = {
  'settings nav': '.settings-nav-groups',
  'settings search': '.settings-search',
  heading: '.settings-page-header',
  ...blocks('.settings-page-body', 5),
};

const firstChat = ({ chats }: DemoKeys) => chats[0] && `/chat/${chats[0].key}`;

const project = (path: string) => (dashboard: DemoKeys) => {
  const folder = dashboard.projects?.[0]?.path;

  return folder && `${path}?project=${encodeURIComponent(folder)}`;
};

const workspace = (
  name: string,
  path: ShiftPage['path'],
  parts: Record<string, Part>,
  rest: Omit<PageDefinition, 'name' | 'path' | 'parts'> = {},
): PageDefinition => ({ name, path, parts: { ...SHELL, ...parts }, ...rest });

const bot = (tab: string, path: string, rows?: string) =>
  workspace(`bot ${tab}`, path, BOT, rows ? { rows: same(rows) } : {});

const SETTINGS_SECTIONS = [
  'account',
  'appearance',
  'sidebar',
  'keyboard',
  'notifications',
  'devices',
  'frame',
  'models',
  'image-generation',
  'instructions',
  'tools',
  'workflow',
  'stages',
  'projects',
  'editor',
  'browser',
  'browser-extension',
  'jira',
  'github',
  'calendars',
  'instances',
  'advanced',
];

const PAGES: PageDefinition[] = [
  workspace(
    'new chat',
    '/chat',
    {
      greeting: '.new-chat-splash h1',
      weather: '.home-weather',
      summary: '.home-summary',
      cards: '.home-cards',
      ...nth('card', '.home-card', 3),
      composer: '.composer',
    },
    { rows: same('.home-card') },
  ),
  workspace('chat', firstChat, CONVERSATION),
  workspace('ticket', '/development/TEST-436', CONVERSATION),
  workspace('development', '/development', {
    ...CONVERSATION,
    main: 'main.main-content > :first-child',
  }),
  workspace(
    'board',
    '/board',
    {
      heading: '.board-heading',
      'new task': '.board-heading > :last-child',
      filters: '.filter-bar',
      'filter 1': '.filter-bar > :first-child',
      columns: '.board-columns',
      ...nth('column', '.board-column', 3),
      ...BOARD_CARDS,
    },
    { rows: same('.board-card-list > .board-card-row') },
  ),
  workspace(
    'jira board',
    '/jira',
    {
      ...PAGE_HEADER,
      'jira toolbar': '.jira-toolbar',
      filters: '.jira-filters',
      columns: '.board-columns',
      ...nth('column', '.board-column', 3),
      ...BOARD_CARDS,
    },
    { rows: same('.board-card-list > .board-card-row') },
  ),
  workspace('jira search', '/jira?tab=search', {
    ...PAGE_HEADER,
    'jira toolbar': '.jira-toolbar',
    ...blocks('.jira-page', 4),
  }),
  workspace('jira issue', '/jira/TEST-436', {
    crumbs: '.page-crumbs',
    'issue header': '.pull-header',
    'issue title': '.pull-header h1',
    'issue meta': '.pull-header-meta',
    'issue actions': '.pull-header .page-actions',
    feed: '.feed',
    ...nth('feed', '.feed > *', 4),
    aside: '.page-aside',
    ...nth('aside', '.page-aside > *', 3),
  }),
  ...(
    [
      ['github', '/github'],
      ['github review', '/github?tab=review'],
      ['github all', '/github?tab=all'],
      ['github actions', '/github?tab=actions'],
      ['github deploy', '/github?tab=deploy'],
    ] as const
  ).map(([name, path]) =>
    workspace(
      name,
      path,
      {
        ...PAGE_HEADER,
        filters: '.page-filters',
        ...nth('card', '.page-card', 2),
        ...nth('row', '.page-rows > li', 3),
      },
      { rows: same('.page-rows > li') },
    ),
  ),
  workspace('github pull request', '/github/aperture/test-chambers/pull/124', {
    crumbs: '.page-crumbs',
    'pull header': '.pull-header',
    'pull title': '.pull-header h1',
    'pull meta': '.pull-header-meta',
    'pull actions': '.pull-header .page-actions',
    'pull tabs': '.pull-tabs',
    feed: '.pull-page .feed',
    'feed 1': '.feed > :first-child',
    composer: '.feed-composer',
    aside: '.page-aside',
    'aside 1': '.page-aside > :first-child',
  }),
  workspace('github actions run', '/github/aperture/test-chambers/actions/runs/9001', {
    crumbs: '.page-crumbs',
    'run header': '.pull-header',
    'run title': '.pull-header h1',
    'run meta': '.pull-header-meta',
    'run actions': '.pull-header .page-actions',
    jobs: '.job-list',
    ...nth('job', '.job-card', 2),
  }),
  workspace(
    'projects',
    '/projects',
    {
      intro: '.projects-home-intro',
      cards: '.project-cards',
      ...nth('card', '.project-card', 2),
      'add project': '.projects-home > :last-child',
    },
    { rows: same('.project-card') },
  ),
  workspace('project', project('/projects'), {
    greeting: '.new-chat-splash h1',
    intro: '.new-chat-intro',
    composer: '.composer',
    main: 'main.main-content > :first-child',
  }),
  workspace('project edit', project('/projects/edit'), {
    heading: '.project-edit-heading',
    ...blocks('.project-edit form', 5),
  }),
  workspace('code', '/code', {
    toolbar: '.code-toolbar',
    'folder picker': '.code-folder-select',
    tree: '.code-tree-pane',
    file: '.code-file-pane',
  }),
  workspace(
    'to-dos',
    '/todos',
    {
      capture: '.todos-heading',
      list: '.todos-list',
      ...nth('group', '.todos-list > .todo-group', 3),
      ...nth('row', '.todo-row', 3),
    },
    { rows: same('.todo-row') },
  ),
  workspace('calendar', '/calendar', {
    header: '.calendar-header',
    title: '.calendar-title',
    'new event': '.calendar-new',
    month: '.calendar-month',
    agenda: '.calendar-agenda',
    'agenda day': '.calendar-agenda-day',
  }),
  workspace(
    'usage',
    '/usage',
    {
      heading: '.usage-heading',
      ...blocks('.usage-view', 3),
      cards: '.usage-cards',
      ...nth('card', '.usage-card', 2),
    },
    { rows: same('.usage-card') },
  ),
  bot('crons', '/bot', '.cron-card'),
  bot('heartbeat', '/bot/heartbeat'),
  bot('memory', '/bot/memory', '.memory-card'),
  bot('persona', '/bot/persona'),
  bot('connectors', '/bot/connectors', '.connector'),
  bot('voice', '/bot/voice'),
  workspace(
    'servers',
    '/servers',
    {
      ...PAGE_HEADER,
      ...blocks('.servers-view', 4),
      cards: '.server-cards',
      ...nth('card', '.server-cards > li', 3),
    },
    { rows: same('.server-card') },
  ),
  workspace('server', '/servers/g1ad0s000000001', {
    back: '.servers-back',
    ...blocks('.servers-view', 5),
    'server title': '.page-header',
    now: '.server-panel',
    charts: '.server-charts',
  }),
  {
    name: 'settings',
    path: '/settings',
    parts: SETTINGS,
  },
  ...SETTINGS_SECTIONS.map((section): PageDefinition => ({
    name: `settings ${section}`,
    path: `/settings/${section}`,
    parts: SETTINGS,
  })),
  {
    name: 'frame screens',
    path: '/settings/frame/screens',
    // A page of its own, without the settings around it.
    ready: '.se-page',
    parts: {
      'top bar': '.se-bar',
      strip: '.se-strip',
      'add panel': '.se-add-panel',
      frame: '.se-center .frame-stage-frame',
      picked: '.se-picked',
    },
  },
];

/**
 * The most layout shift each page may show on a first visit and on a return visit, at the wide,
 * laptop and phone sizes, whatever the baseline holds: the worst the sweep measured, with a margin
 * of 15% or 0.005, and never under 0.015, which Chrome's scoring of the sidebar's lists landing can
 * reach. A return visit, which finds the shapes the app remembered, should move nothing. A first
 * visit keeps a few leftovers that only a remembered shape fixes: a phone's composer that opens for a
 * usage warning (new chat, project) and a path that wraps over several lines (settings projects). A
 * change that stops a page shifting lowers its line here.
 */
type Sized = [wide: number, laptop: number, phone: number];

const BUDGETS: Record<string, Record<Visit, Sized>> = {
  'new chat': { first: [0.015, 0.015, 0.107], return: [0.015, 0.015, 0.015] },
  chat: { first: [0.015, 0.015, 0.015], return: [0.015, 0.015, 0.015] },
  ticket: { first: [0.015, 0.015, 0.015], return: [0.015, 0.015, 0.015] },
  development: { first: [0.015, 0.015, 0.015], return: [0.015, 0.015, 0.015] },
  board: { first: [0.015, 0.015, 0.015], return: [0.015, 0.015, 0.015] },
  'jira board': { first: [0.015, 0.015, 0.015], return: [0.015, 0.015, 0.015] },
  'jira search': { first: [0.015, 0.015, 0.015], return: [0.015, 0.015, 0.015] },
  'jira issue': { first: [0.015, 0.015, 0.015], return: [0.015, 0.015, 0.015] },
  github: { first: [0.015, 0.015, 0.015], return: [0.015, 0.015, 0.015] },
  'github review': { first: [0.015, 0.015, 0.015], return: [0.015, 0.015, 0.015] },
  'github all': { first: [0.015, 0.015, 0.015], return: [0.015, 0.015, 0.015] },
  'github actions': { first: [0.015, 0.015, 0.015], return: [0.015, 0.015, 0.015] },
  'github deploy': { first: [0.015, 0.015, 0.015], return: [0.015, 0.015, 0.015] },
  'github pull request': { first: [0.015, 0.015, 0.015], return: [0.015, 0.015, 0.015] },
  'github actions run': { first: [0.015, 0.015, 0.015], return: [0.015, 0.015, 0.015] },
  projects: { first: [0.015, 0.015, 0.015], return: [0.015, 0.015, 0.015] },
  project: { first: [0.015, 0.015, 0.186], return: [0.015, 0.015, 0.015] },
  'project edit': { first: [0.015, 0.015, 0.015], return: [0.015, 0.015, 0.015] },
  code: { first: [0.015, 0.015, 0.015], return: [0.015, 0.015, 0.015] },
  'to-dos': { first: [0.015, 0.015, 0.015], return: [0.015, 0.015, 0.015] },
  calendar: { first: [0.015, 0.015, 0.015], return: [0.015, 0.015, 0.015] },
  usage: { first: [0.015, 0.015, 0.015], return: [0.015, 0.015, 0.015] },
  'bot crons': { first: [0.015, 0.015, 0.015], return: [0.015, 0.015, 0.015] },
  'bot heartbeat': { first: [0.015, 0.015, 0.015], return: [0.015, 0.015, 0.015] },
  'bot memory': { first: [0.015, 0.015, 0.015], return: [0.015, 0.015, 0.015] },
  'bot persona': { first: [0.015, 0.015, 0.015], return: [0.015, 0.015, 0.015] },
  'bot connectors': { first: [0.015, 0.015, 0.015], return: [0.015, 0.015, 0.015] },
  'bot voice': { first: [0.015, 0.015, 0.015], return: [0.015, 0.015, 0.015] },
  servers: { first: [0.015, 0.015, 0.015], return: [0.015, 0.015, 0.015] },
  server: { first: [0.015, 0.015, 0.015], return: [0.015, 0.015, 0.015] },
  settings: { first: [0.015, 0.015, 0.015], return: [0.015, 0.015, 0.015] },
  'settings account': { first: [0.015, 0.015, 0.015], return: [0.015, 0.015, 0.015] },
  'settings appearance': { first: [0.015, 0.015, 0.015], return: [0.015, 0.015, 0.015] },
  'settings sidebar': { first: [0.015, 0.015, 0.015], return: [0.015, 0.015, 0.015] },
  'settings keyboard': { first: [0.015, 0.015, 0.015], return: [0.015, 0.015, 0.015] },
  'settings notifications': { first: [0.015, 0.015, 0.015], return: [0.015, 0.015, 0.015] },
  'settings devices': { first: [0.015, 0.015, 0.015], return: [0.015, 0.015, 0.015] },
  'settings frame': { first: [0.015, 0.015, 0.015], return: [0.015, 0.015, 0.015] },
  'settings models': { first: [0.015, 0.015, 0.015], return: [0.015, 0.015, 0.015] },
  'settings image-generation': { first: [0.015, 0.015, 0.015], return: [0.015, 0.015, 0.015] },
  'settings instructions': { first: [0.015, 0.015, 0.015], return: [0.015, 0.015, 0.015] },
  'settings tools': { first: [0.015, 0.015, 0.015], return: [0.015, 0.015, 0.015] },
  'settings workflow': { first: [0.015, 0.015, 0.015], return: [0.015, 0.015, 0.015] },
  'settings stages': { first: [0.015, 0.015, 0.015], return: [0.015, 0.015, 0.015] },
  'settings projects': { first: [0.015, 0.015, 0.095], return: [0.015, 0.015, 0.015] },
  'settings editor': { first: [0.015, 0.015, 0.015], return: [0.015, 0.015, 0.015] },
  'settings browser': { first: [0.015, 0.015, 0.015], return: [0.015, 0.015, 0.015] },
  'settings browser-extension': { first: [0.015, 0.015, 0.015], return: [0.015, 0.015, 0.015] },
  'settings jira': { first: [0.015, 0.015, 0.015], return: [0.015, 0.015, 0.015] },
  'settings github': { first: [0.015, 0.015, 0.015], return: [0.015, 0.015, 0.015] },
  'settings calendars': { first: [0.015, 0.015, 0.015], return: [0.015, 0.015, 0.015] },
  'settings instances': { first: [0.015, 0.015, 0.015], return: [0.015, 0.015, 0.015] },
  'settings advanced': { first: [0.015, 0.015, 0.015], return: [0.015, 0.015, 0.015] },
  'frame screens': { first: [0.015, 0.015, 0.015], return: [0.015, 0.015, 0.015] },
};

const sized = ([wide, laptop, phone]: Sized): Budget => ({
  wide,
  laptop,
  phone,
});

const budgetOf = (name: string): Record<Visit, Budget> => {
  const budget = BUDGETS[name];

  if (!budget) throw new Error(`The shift page ${name} has no budget.`);

  return { first: sized(budget.first), return: sized(budget.return) };
};

export const SHIFT_PAGES: ShiftPage[] = PAGES.map((page) => ({
  ...page,
  budget: budgetOf(page.name),
}));

/** @vitest-environment happy-dom */
import { expect, it } from 'bun:test';

import { screen, waitFor, within } from '@testing-library/react';
import type { HomeCard } from '@visor/shared/home-cards';
import type { Todo } from '@visor/shared/todo-list';
import { testQueryClient } from '@visor/testing/render.fixture';

import { DASHBOARD_KEY } from '@/web/data/query-keys';
import { SETTINGS_KEY } from '@/web/settings/data';
import { settingsFixture } from '@/web/settings/fixtures.test-utils';
import { renderWebComponent } from '@/web/testing/render.fixture';
import { seedNeeds } from '@/web/tickets/needs-backend.fixture';
import { todo } from '@/web/todos/todo.fixture';

import { homeBackend, MINUTE, noonZone, SERVERS } from './home-backend.fixture';
import { HomeProviders, homeRoutes, HomeShell } from './Home.fixture';

type Options = NonNullable<Parameters<typeof homeBackend>[0]> & {
  /** The dashboard and Needs you are already in the cache, as when coming back to Home. */
  cached?: boolean;
  /** How many cards Home shows once it has loaded; the default three without. */
  shown?: number;
};

// Hold a source to see Home while it loads; otherwise wait for everything to land.
const open = async ({ cached = false, ...options }: Options = {}) => {
  const backend = homeBackend(options);
  const queryClient = testQueryClient();

  // The settings the app opened with, which Home reads its cards from until the dashboard lands.
  queryClient.setQueryData(SETTINGS_KEY, {
    ...settingsFixture,
    settings: { ...settingsFixture.settings, homeCards: options.cards },
  });

  // The sidebar follows Needs you on every page, so its answer is there whenever the dashboard is.
  if (cached) await seedNeeds(queryClient, { dashboard: backend.current(), linked: [] });

  const view = await renderWebComponent(
    <HomeProviders>
      <HomeShell />
    </HomeProviders>,
    {
      dashboard: cached ? backend.current() : null,
      queryClient,
      routes: homeRoutes,
      handleRequest: backend.handleRequest,
      // About noon, so today's events never cross midnight mid-test.
      timeZone: noonZone(),
    },
  );

  await waitFor(() => {
    if (cached || options.held || options.linkedHeld || options.reading) {
      expect(document.querySelector('.new-chat-splash h1')).not.toBeNull();

      return;
    }

    expect(document.querySelectorAll('.home-card')).toHaveLength(options.shown ?? 3);
    expect(document.querySelector('[aria-busy]')).toBeNull();
  });

  const text = (selector: string) => document.querySelector(selector)?.textContent ?? null;

  const card = (title: string) =>
    [...document.querySelectorAll('.home-card')].find(
      (item) => item.querySelector('h2')?.textContent === title,
    ) ?? null;

  const addTodo = async (title: string) => {
    await view.user.type(screen.getByRole('textbox', { name: 'Add a todo' }), title);
    await view.user.keyboard('{Enter}');
  };

  return { ...view, ...backend, queryClient, text, card, addTodo };
};

const region = (name: string) => screen.getByRole('region', { name });

// Each card's line for having nothing, which none may say before its sources have answered.
const EMPTY = { needs: 'All clear', today: 'Free for the rest of today', todos: 'Nothing to do' };

const needsRows = () => [...document.querySelectorAll('.home-card:first-child .home-rows > li')];

it('dismisses a Needs you row from its right-click menu, with Undo, and counts it out', async () => {
  const overdue: Todo = {
    ...todo,
    id: 'todo-overdue',
    title: 'Pay the water bill',
    dueAt: new Date(Date.now() - 10 * MINUTE).toISOString(),
  };

  const page = await open({ extra: [overdue] });
  const row = () => needsRows().find((li) => li.textContent?.includes('Pay the water bill'));

  const dismiss = async () =>
    (await screen.findAllByRole('menuitem')).find((item) => item.textContent === 'Dismiss');

  expect(page.text('.home-summary')).toStartWith('7 things need you.');

  const target = row();

  if (!target) throw new Error('The overdue row is missing.');

  await page.user.pointer({ keys: '[MouseRight]', target });

  const item = await dismiss();

  if (!item) throw new Error('The row has no Dismiss.');

  await page.user.click(item);
  await waitFor(() => expect(row()).toBeUndefined());
  expect(page.text('.home-summary')).toStartWith('6 things need you.');
  expect(
    page.requests.find((request) => request.path === '/api/needs/dismissals')?.body,
  ).toMatchObject({
    add: [{ mode: 'dismiss', key: `dismiss:todo:todo-overdue:${overdue.dueAt}` }],
  });

  const toast = await screen.findByRole('alertdialog', { name: 'Dismissed' });

  await page.user.click(within(toast).getByRole('button', { name: 'Undo' }));
  await waitFor(() => expect(row()).toBeDefined());
  expect(page.text('.home-summary')).toStartWith('7 things need you.');
});

it('shows what needs the owner, the rest of today and open todos, and checks one off or adds one', async () => {
  const page = await open();

  expect(page.text('.home-summary')).toStartWith('6 things need you. Your next meeting is at ');
  expect(document.querySelector('.home-summary > svg')).not.toBeNull();
  expect(document.querySelector('.home-weather')).toBeNull();
  expect(page.requests.some((request) => request.path.includes('weather'))).toBe(false);

  const needs = page.card('Needs you')?.textContent;

  expect(needs).toContain('All 6');
  expect(needs).toContain('Fix PROJ-1');
  expect(needs).toContain('Start Implement');
  expect(needs).toContain('Fix PROJ-5');
  expect(needs).not.toContain('Fix PROJ-6');
  expect(needsRows()).toHaveLength(5);

  const today = page.card('Today')?.textContent;

  expect(today).toContain('Design review');
  expect(today).toContain('DoneMorning briefing');
  expect(page.card('Todos')?.textContent).toContain('Water the plantsToday');

  await page.user.click(screen.getByRole('checkbox', { name: 'Complete Water the plants' }));
  await waitFor(() =>
    expect(document.querySelector('.home-cards')?.textContent).not.toContain('Water the plants'),
  );
  expect(page.requests.find((request) => request.path.endsWith('/complete'))).toEqual({
    method: 'POST',
    path: '/api/todos/todo-due/complete',
    body: { revision: 0 },
  });

  await page.addTodo('Call the plumber');
  await waitFor(() =>
    expect(
      [...document.querySelectorAll('.home-rows')].some((rows) =>
        rows.textContent?.includes('Call the plumber'),
      ),
    ).toBe(true),
  );
  expect(page.requests.find((request) => request.path === '/api/todos')?.body).toEqual({
    title: 'Call the plumber',
    notes: '',
  });
});

it('reads the weather once Home Assistant is connected', async () => {
  const page = await open({ homeAssistant: true });

  // The loading skeleton holds the weather's place with the same class, so wait for the real line.
  await waitFor(() =>
    expect(document.querySelector('.home-weather:not([data-skeleton])')).not.toBeNull(),
  );
  expect(page.text('.home-weather:not([data-skeleton])')).toBe('62° and partly cloudy');
});

it('holds the cards with a skeleton while the dashboard loads, announcing only that it loads', async () => {
  const { promise: held, resolve: release } = Promise.withResolvers<void>();

  try {
    await open({ homeAssistant: true, held });

    const status = await waitFor(() => {
      const found = document.querySelector('[role="status"][aria-busy="true"]');

      expect(found).not.toBeNull();

      return found as Element;
    });

    expect([
      status.getAttribute('aria-label'),
      status.querySelectorAll('.home-card').length,
    ]).toEqual(['Loading Home', 3]);
    expect(
      [...document.querySelectorAll('.home-card h2')].map((title) => title.textContent),
    ).toEqual(['Needs you', 'Today', 'Todos']);
    // Bones are hidden from assistive tech, so only the one "Loading Home" is announced.
    expect(
      [...document.querySelectorAll('.bone')].every((bone) => bone.closest('[aria-hidden="true"]')),
    ).toBe(true);
    expect(document.querySelector('.home-card .todo-capture .bone-field')).not.toBeNull();

    for (const text of Object.values(EMPTY)) expect(screen.queryByText(text)).toBeNull();

    release();
    await waitFor(() => expect(document.querySelector('[aria-busy], .bone')).toBeNull());
  } finally {
    release();
  }
});

it('says there is nothing to do above the add field when nothing is open, and the first one added replaces it', async () => {
  const page = await open({ todos: false });
  const todosCard = () => page.card('Todos');

  expect(todosCard()?.querySelector('.home-empty-state')?.textContent).toContain('Nothing to do');
  expect(todosCard()?.querySelector('.home-rows')).toBeNull();
  expect(todosCard()?.querySelector('.home-card-link')).toBeNull();
  expect(todosCard()?.querySelector('input[aria-label="Add a todo"]')).not.toBeNull();

  await page.addTodo('Call the plumber');
  await waitFor(() =>
    expect(todosCard()?.querySelector('.home-rows')?.textContent).toContain('Call the plumber'),
  );
  expect(todosCard()?.textContent).toContain('All 1');
  expect(todosCard()?.querySelector('.home-empty-state')).toBeNull();
});

it('holds Needs you on bones, not all clear, until the linked instances answer, then lists theirs', async () => {
  const { promise: linkedHeld, resolve: release } = Promise.withResolvers<void>();

  try {
    await open({ quiet: true, linked: true, linkedHeld });
    // The dashboard has landed: the other cards know they're empty.
    await screen.findByText(EMPTY.todos);
    expect(screen.queryByText(EMPTY.today)).not.toBeNull();
    expect(region('Needs you').getAttribute('aria-busy')).toBe('true');
    expect(screen.queryByText(EMPTY.needs)).toBeNull();
    expect(
      [...region('Needs you').querySelectorAll('.bone')].every((bone) =>
        bone.closest('[aria-hidden="true"]'),
      ),
    ).toBe(true);

    release();
    // Its key in its words, and the instance it's on as the row's mark.
    await waitFor(() => expect(within(region('Needs you')).queryByText('TEST-412')).not.toBeNull());
    expect(
      within(region('Needs you')).getAllByRole('img', { name: 'On GLaDOS' }).length,
    ).toBeGreaterThan(0);
    expect(region('Needs you').hasAttribute('aria-busy')).toBe(false);
    expect(screen.queryByText(EMPTY.needs)).toBeNull();
  } finally {
    release();
  }
});

it('says all clear once every source Needs you reads has answered with nothing', async () => {
  const { promise: linkedHeld, resolve: release } = Promise.withResolvers<void>();

  try {
    await open({ quiet: true, linkedHeld });
    await screen.findByText(EMPTY.todos);
    expect(screen.queryByText(EMPTY.needs)).toBeNull();

    release();
    await screen.findByText(EMPTY.needs);
    expect(document.querySelector('[aria-busy], .bone')).toBeNull();
  } finally {
    release();
  }
});

it('says all clear when a linked instance read fails rather than waiting on it', async () => {
  // Without a link the fixture answers the linked read with an error.
  await open({ quiet: true });

  expect(screen.queryByText(EMPTY.needs)).not.toBeNull();
});

it('holds Today on bones while the other calendars are first read, then shows their events', async () => {
  const page = await open({ quiet: true, reading: true });

  await screen.findByText(EMPTY.todos);
  expect(region('Today').getAttribute('aria-busy')).toBe('true');
  expect(screen.queryByText(EMPTY.today)).toBeNull();
  // The briefing that already ran still shows under the bones.
  expect(within(region('Today')).queryByText('Morning briefing')).not.toBeNull();

  page.finishReading();
  await page.queryClient.invalidateQueries({ queryKey: DASHBOARD_KEY });
  await waitFor(() => expect(within(region('Today')).queryByText('Design review')).not.toBeNull());
  // Needs you settles once its stream says the calendars are read too.
  await waitFor(() => expect(document.querySelector('[aria-busy], .bone')).toBeNull());
});

it("shows Visor's own events at once while the other calendars are still read", async () => {
  await open({ reading: true });

  await waitFor(() => expect(within(region('Today')).queryByText('Design review')).not.toBeNull());
  expect(region('Today').hasAttribute('aria-busy')).toBe(false);
});

it('shows a cached dashboard at once, with no skeleton', async () => {
  const page = await open({ cached: true });

  // Before any request is answered.
  expect(page.card('Needs you')?.textContent).toContain('Fix PROJ-1');
  expect(page.card('Today')?.textContent).toContain('Design review');
  expect(page.card('Todos')?.textContent).toContain('Water the plants');
  expect(document.querySelector('[aria-busy], .bone')).toBeNull();
});

// The owner's own Home as Customize Home saved it before the grid: the clock across the top, then
// Working, the weather two columns wide and what needs them.
const LAYOUT: HomeCard[] = [
  { id: 'clock', kind: 'clock', width: 3 },
  { id: 'working', kind: 'working' },
  { id: 'weather', kind: 'weather', width: 2 },
  { id: 'needs', kind: 'needs' },
];

// Each card's title and its place on the grid, in the page's order.
const laidOut = () =>
  [...document.querySelectorAll<HTMLElement>('.home-cards > .home-card')].map((card) => [
    card.querySelector('h2')?.textContent,
    card.style.gridArea,
  ]);

// Rows of three columns of four cells, each at its kind's medium height: three for the clock and the
// weather, six for a list.
const PLACED = [
  ['Clock', '1 / 1 / span 3 / span 12'],
  ['Working', '4 / 1 / span 6 / span 4'],
  ['Weather', '4 / 5 / span 3 / span 8'],
  ['Needs you', '10 / 1 / span 6 / span 4'],
];

it('places the cards Customize Home saved before the grid as Home showed them, in reading order', async () => {
  const page = await open({ cards: LAYOUT, shown: 4, homeAssistant: true, working: true });

  expect(laidOut()).toEqual(PLACED);

  // What's running first, then the cron that runs next.
  const working = [...(page.card('Working')?.querySelectorAll('.home-rows > li') ?? [])];

  expect(working.map((row) => row.textContent)).toEqual([
    expect.stringContaining('Tidy the release notes'),
    expect.stringContaining('Morning briefing'),
  ]);

  await waitFor(() => expect(page.card('Weather')?.textContent).toContain('62°Partly cloudy'));
  expect(page.card('Clock')?.querySelector('time')?.getAttribute('datetime')).toEndWith(':00.000Z');
});

it('lays boxed cards where they were put, in reading order whatever the saved order', async () => {
  await open({
    shown: 3,
    cards: [
      { id: 'todos', kind: 'todos', x: 6, y: 0, w: 6, h: 9 },
      { id: 'clock', kind: 'clock', x: 0, y: 2, w: 6, h: 2 },
      { id: 'needs', kind: 'needs', x: 0, y: 0, w: 6, h: 2 },
    ],
  });

  expect(laidOut()).toEqual([
    ['Needs you', '1 / 1 / span 2 / span 6'],
    ['Todos', '1 / 7 / span 9 / span 6'],
    ['Clock', '3 / 1 / span 2 / span 6'],
  ]);
});

it('says where the weather comes from without Home Assistant, and steps a card aside with its view', async () => {
  const cards: HomeCard[] = [
    { id: 'today', kind: 'today' },
    { id: 'weather', kind: 'weather' },
    { id: 'working', kind: 'working' },
  ];

  const page = await open({ cards, shown: 2, off: ['calendar'], quiet: true });

  // Today steps aside and the cards after it move up a place.
  expect(laidOut()).toEqual([
    ['Weather', '1 / 1 / span 3 / span 4'],
    ['Working', '1 / 5 / span 6 / span 4'],
  ]);
  expect(page.card('Weather')?.textContent).toContain(
    'No weatherConnect Home Assistant under Bot, Connectors.',
  );
  expect(
    within(region('Weather')).getByRole('link', { name: 'Bot, Connectors' }).getAttribute('href'),
  ).toBe('/bot/connectors');
  expect(page.card('Working')?.textContent).toContain('Morning briefing');
  expect(page.requests.some((request) => request.path.includes('weather'))).toBe(false);
});

it('holds the saved cards in their places with a skeleton while the dashboard loads', async () => {
  const { promise: held, resolve: release } = Promise.withResolvers<void>();

  try {
    await open({ cards: LAYOUT, held });

    const status = await screen.findByRole('status', { name: 'Loading Home' });

    expect(laidOut()).toEqual(PLACED);
    // The clock needs nothing to load, so it tells the time at once.
    expect(status.querySelector('time')).not.toBeNull();

    release();
    await waitFor(() => expect(document.querySelector('[aria-busy], .bone')).toBeNull());
    expect(laidOut()).toEqual(PLACED);
  } finally {
    release();
  }
});

// The cards Home added with its grid, as large as they come.
const NEW_KINDS: HomeCard[] = [
  { id: 'atlas', kind: 'server', x: 0, y: 0, w: 6, h: 6 },
  { id: 'busy', kind: 'containers', x: 6, y: 0, w: 6, h: 6 },
  { id: 'hours', kind: 'weather', shows: 'hourly', x: 0, y: 6, w: 12, h: 5 },
  { id: 'days', kind: 'weather', shows: 'daily', x: 0, y: 11, w: 12, h: 6 },
  { id: 'now', kind: 'weather', x: 0, y: 17, w: 6, h: 6 },
];

it("shows a server's readings, the busiest containers and the weather's hours and days", async () => {
  const page = await open({ cards: NEW_KINDS, shown: 5, homeAssistant: true, servers: SERVERS });

  // With no system named, the first Beszel lists.
  await waitFor(() => expect(region('Atlas').textContent).toContain('Up 12 days'));
  expect(
    within(region('Atlas'))
      .getAllByRole('meter')
      .map((meter) => meter.getAttribute('aria-valuetext')),
  ).toEqual(['12%', '41%, 6.5 of 16 GB', '83%, 415 of 500 GB']);
  expect(region('Atlas').textContent).toContain('14 containers');
  expect(region('Atlas').textContent).toContain('Debian 13');

  const busy = await waitFor(() => {
    const rows = within(region('Busiest containers')).getAllByRole('listitem');

    expect(rows.length).toBeGreaterThan(0);

    return rows;
  });

  expect(busy[0]?.textContent).toBe('immichAtlas1.6 GB40%');

  const [hours, days] = await waitFor(() => {
    const lists = [
      screen.getByRole('list', { name: 'Next hours' }),
      screen.getByRole('list', { name: 'Next days' }),
    ];

    return lists;
  });

  expect(within(hours as HTMLElement).getAllByRole('listitem')).toHaveLength(12);
  expect(within(days as HTMLElement).getAllByRole('listitem')).toHaveLength(7);
  expect(days?.textContent).toStartWith('Today');

  // The weather now, as large as it comes, reads what it's like under the temperature.
  await waitFor(() =>
    expect(screen.getAllByRole('region', { name: 'Weather' }).at(-1)?.textContent).toContain(
      'Feels like60°',
    ),
  );
  expect(page.requests.filter((request) => request.path === '/api/servers')).toHaveLength(1);
});

it('says plainly when Beszel is not set up or no longer has the system a card names', async () => {
  await open({
    shown: 3,
    cards: [
      { id: 'gone', kind: 'server', system: 'gone1' },
      { id: 'busy', kind: 'containers' },
      { id: 'hours', kind: 'weather', shows: 'hourly' },
    ],
    servers: { ...SERVERS, containers: [] },
  });

  await waitFor(() => expect(region('Server').textContent).toContain('Server not found'));
  expect(region('Busiest containers').textContent).toContain(
    'No containersBeszel reports no running containers.',
  );
  expect(region('Weather').textContent).toContain('No weather');
});

it('points to Connectors when Beszel is not connected', async () => {
  await open({
    shown: 2,
    cards: [
      { id: 'atlas', kind: 'server' },
      { id: 'busy', kind: 'containers' },
    ],
  });

  await waitFor(() =>
    expect(region('Server').textContent).toContain(
      'No serverConnect Beszel under Bot, Connectors.',
    ),
  );
  expect(region('Busiest containers').textContent).toContain(
    'Connect Beszel under Bot, Connectors.',
  );
});

// Needs you's rows at a size, with its link to the rest.
const needsAt = async (box: Pick<HomeCard, 'w' | 'h'>) => {
  const page = await open({
    shown: 1,
    cards: [{ id: 'needs', kind: 'needs', x: 0, y: 0, w: box.w, h: box.h }],
  });

  const shown = {
    rows: region('Needs you').querySelectorAll('.home-rows > li').length,
    all: within(region('Needs you')).queryByRole('button', { name: /^All/ })?.textContent,
  };

  page.unmount();

  return shown;
};

it('lists as many rows as fit its size, with the rest behind All, and all of them when they fit', async () => {
  // Three rows hold one title over its detail, one row only the header, and nine all six.
  expect(await needsAt({ w: 4, h: 3 })).toEqual({ rows: 1, all: 'All 6' });
  expect(await needsAt({ w: 12, h: 1 })).toEqual({ rows: 0, all: 'All 6' });
  expect(await needsAt({ w: 6, h: 9 })).toEqual({ rows: 6, all: undefined });
});

it('keeps the add field in a short Todos card and drops it from a shorter one', async () => {
  const todos = async (h: number) => {
    const page = await open({
      shown: 1,
      cards: [{ id: 'todos', kind: 'todos', x: 0, y: 0, w: 4, h }],
    });

    const shown = {
      rows: region('Todos').querySelectorAll('.home-rows > li').length,
      field: !!region('Todos').querySelector('input[aria-label="Add a todo"]'),
    };

    page.unmount();

    return shown;
  };

  expect(await todos(3)).toEqual({ rows: 0, field: true });
  expect(await todos(4)).toEqual({ rows: 2, field: true });
  expect(await todos(2)).toEqual({ rows: 0, field: false });
});

it('counts what is running when a short Working card has no room to list it', async () => {
  const page = await open({
    shown: 1,
    working: true,
    cards: [{ id: 'working', kind: 'working', x: 0, y: 0, w: 4, h: 2 }],
  });

  expect(page.card('Working')?.textContent).toBe('Working1 running');
});

it('keeps a row for the next event in a small Today card, under no more finished crons than fit', async () => {
  const page = await open({
    shown: 1,
    digest: true,
    cards: [{ id: 'today', kind: 'today', x: 0, y: 0, w: 4, h: 3 }],
  });

  // Three rows' room under the header is two lines: the meeting, then the latest finished cron.
  const rows = [...(page.card('Today')?.querySelectorAll('.home-rows > li') ?? [])];

  expect(rows.map((row) => row.textContent)).toEqual([
    expect.stringContaining('Design review'),
    expect.stringContaining('Done'),
  ]);
});

it('closes up the rows a card hidden with its view leaves empty, but not a hole beside another card', async () => {
  const page = await open({
    shown: 2,
    off: ['calendar'],
    cards: [
      { id: 'today', kind: 'today', x: 0, y: 0, w: 12, h: 3 },
      { id: 'needs', kind: 'needs', x: 0, y: 3, w: 6, h: 6 },
      { id: 'clock', kind: 'clock', x: 6, y: 3, w: 6, h: 3 },
    ],
  });

  expect(laidOut()).toEqual([
    ['Needs you', '1 / 1 / span 6 / span 6'],
    ['Clock', '1 / 7 / span 3 / span 6'],
  ]);
  page.unmount();

  await open({
    shown: 2,
    off: ['calendar'],
    cards: [
      { id: 'today', kind: 'today', x: 0, y: 0, w: 6, h: 3 },
      { id: 'clock', kind: 'clock', x: 6, y: 0, w: 6, h: 2 },
      { id: 'needs', kind: 'needs', x: 0, y: 3, w: 6, h: 6 },
    ],
  });

  // The clock still holds the top row, so only the row under it, which nothing shows in, closes.
  expect(laidOut()).toEqual([
    ['Clock', '1 / 7 / span 2 / span 6'],
    ['Needs you', '3 / 1 / span 6 / span 6'],
  ]);
});

/** @jest-environment happy-dom */
import { expect, it } from 'bun:test';

import { screen, waitFor, within } from '@testing-library/react';
import type { HomeCard } from '@visor/shared/home-cards';
import type { Todo } from '@visor/shared/todo-list';
import { testQueryClient } from '@visor/testing/render.fixture';

import { DASHBOARD_KEY } from '@/web/data/query-keys';
import { SETTINGS_KEY } from '@/web/settings/data';
import { settingsFixture } from '@/web/settings/fixtures.test-utils';
import { renderWebComponent } from '@/web/testing/render.fixture';
import { todo } from '@/web/todos/todo.fixture';

import { homeBackend, MINUTE, noonZone } from './home-backend.fixture';
import { HomeProviders, homeRoutes, HomeShell } from './Home.fixture';

type Options = NonNullable<Parameters<typeof homeBackend>[0]> & {
  /** The dashboard is already in the cache, as when coming back to Home. */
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
    await view.user.type(screen.getByRole('textbox', { name: 'Add a to-do' }), title);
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

it('shows what needs the owner, the rest of today and open to-dos, and checks one off or adds one', async () => {
  const page = await open();

  expect(page.text('.home-summary')).toStartWith('6 things need you. Your next meeting is at ');
  expect(document.querySelector('.home-summary > svg')).not.toBeNull();
  expect(document.querySelector('.home-weather')?.textContent).toBe('');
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
  expect(page.card('To-dos')?.textContent).toContain('Water the plantsToday');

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
    ).toEqual(['Needs you', 'Today', 'To-dos']);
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
  const todosCard = () => page.card('To-dos');

  expect(todosCard()?.querySelector('.home-empty-state')?.textContent).toContain('Nothing to do');
  expect(todosCard()?.querySelector('.home-rows')).toBeNull();
  expect(todosCard()?.querySelector('.home-card-link')).toBeNull();
  expect(todosCard()?.querySelector('input[aria-label="Add a to-do"]')).not.toBeNull();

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
    await waitFor(() =>
      expect(within(region('Needs you')).queryByText('GLaDOS · TEST-412')).not.toBeNull(),
    );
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
  expect(document.querySelector('[aria-busy], .bone')).toBeNull();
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
  expect(page.card('To-dos')?.textContent).toContain('Water the plants');
  expect(document.querySelector('[aria-busy], .bone')).toBeNull();
});

// The owner's own Home: the clock across the top, then Working, the weather two columns wide and
// what needs them.
const LAYOUT: HomeCard[] = [
  { id: 'clock', kind: 'clock', width: 3 },
  { id: 'working', kind: 'working' },
  { id: 'weather', kind: 'weather', width: 2 },
  { id: 'needs', kind: 'needs' },
];

const laidOut = () =>
  [...document.querySelectorAll('.home-cards > .home-card')].map((card) => [
    card.querySelector('h2')?.textContent,
    card.getAttribute('data-width'),
  ]);

it('lays out the cards picked in Customize Home, in their order and widths', async () => {
  const page = await open({ cards: LAYOUT, shown: 4, homeAssistant: true, working: true });

  expect(laidOut()).toEqual([
    ['Clock', '3'],
    ['Working', '1'],
    ['Weather', '2'],
    ['Needs you', '1'],
  ]);

  // What's running first, then the cron that runs next.
  const working = [...(page.card('Working')?.querySelectorAll('.home-rows > li') ?? [])];

  expect(working.map((row) => row.textContent)).toEqual([
    expect.stringContaining('Tidy the release notes'),
    expect.stringContaining('Morning briefing'),
  ]);

  await waitFor(() => expect(page.card('Weather')?.textContent).toContain('62°Partly cloudy'));
  expect(page.card('Clock')?.querySelector('time')?.getAttribute('datetime')).toEndWith(':00.000Z');
});

it('says where the weather comes from without Home Assistant, and steps a card aside with its view', async () => {
  const cards: HomeCard[] = [
    { id: 'today', kind: 'today' },
    { id: 'weather', kind: 'weather' },
    { id: 'working', kind: 'working' },
  ];

  const page = await open({ cards, shown: 2, off: ['calendar'], quiet: true });

  expect(laidOut().map(([title]) => title)).toEqual(['Weather', 'Working']);
  expect(page.card('Weather')?.textContent).toContain(
    'No weatherConnect Home Assistant under Bot, Connectors.',
  );
  expect(page.card('Working')?.textContent).toContain('Morning briefing');
  expect(page.requests.some((request) => request.path.includes('weather'))).toBe(false);
});

it('holds the saved cards in their places with a skeleton while the dashboard loads', async () => {
  const { promise: held, resolve: release } = Promise.withResolvers<void>();

  try {
    await open({ cards: LAYOUT, held });

    const status = await screen.findByRole('status', { name: 'Loading Home' });

    expect(laidOut()).toEqual([
      ['Clock', '3'],
      ['Working', '1'],
      ['Weather', '2'],
      ['Needs you', '1'],
    ]);
    // The clock needs nothing to load, so it tells the time at once.
    expect(status.querySelector('time')).not.toBeNull();

    release();
    await waitFor(() => expect(document.querySelector('[aria-busy], .bone')).toBeNull());
    expect(laidOut().map(([title]) => title)).toEqual(['Clock', 'Working', 'Weather', 'Needs you']);
  } finally {
    release();
  }
});

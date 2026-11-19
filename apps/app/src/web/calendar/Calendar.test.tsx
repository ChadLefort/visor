/** @vitest-environment happy-dom */
import { expect, it } from 'bun:test';

import { act, screen, waitFor } from '@testing-library/react';

import { DASHBOARD_KEY } from '@/web/data/query-keys';
import { renderWebComponent } from '@/web/testing/render.fixture';
import { todo } from '@/web/todos/todo.fixture';

import {
  calendarBackend,
  type CalendarBackendOptions,
  HOME_CALENDAR,
} from './calendar-backend.fixture';
import { calendarLook } from './calendar-style';
import { calendarClient, calendarRoutes, CalendarShell } from './Calendar.fixture';
import { fixtureDashboard, fixtureEvent, fixtureProjectConversation } from './event.fixture';
import { CALENDAR_KEY } from './hooks';

type CalendarOptions = CalendarBackendOptions & {
  date?: string;
  view?: 'month' | 'week' | 'agenda';
};

const one = <T extends HTMLElement = HTMLElement>(selector: string) => {
  const found = document.querySelector<T>(selector);

  if (!found) throw new Error(`Nothing matches ${selector}.`);

  return found;
};

const find = <T extends HTMLElement = HTMLElement>(
  selector: string,
  match: (element: T) => boolean,
) => {
  const found = [...document.querySelectorAll<T>(selector)].find(match);

  if (!found) throw new Error(`No ${selector} matches.`);

  return found;
};

const location = () => one('.app-shell').dataset.location ?? '';
const search = (name: string) => new URL(location(), 'http://fixture').searchParams.get(name);
const waitText = (text: string) => waitFor(() => expect(document.body.textContent).toContain(text));

// A desktop calendar on 15 April 2030 unless `date` says otherwise.
const openCalendar = async ({ date, view, ...options }: CalendarOptions = {}) => {
  const backend = calendarBackend(options);
  const query = new URLSearchParams({ date: date ?? '2030-04-15', ...(view ? { view } : {}) });
  const queryClient = calendarClient(false);

  const view_ = await renderWebComponent(<CalendarShell />, {
    dashboard: null,
    queryClient,
    route: `/calendar?${query}`,
    routes: calendarRoutes,
    handleRequest: backend.handleRequest,
    // The calendar reads its days in UTC, as the Chrome test's page does.
    timeZone: 'UTC',
  });

  await screen.findByLabelText('Calendar view');

  const { user } = view_;

  // A button by its text or label, as the Chrome test's clicks found them.
  const clickText = (text: string) =>
    user.click(
      find(
        'button',
        (button) =>
          button.textContent?.trim() === text || button.getAttribute('aria-label') === text,
      ),
    );

  const fill = async (selector: string, value: string) => {
    const input = one<HTMLInputElement>(selector);

    await user.clear(input);
    await user.type(input, value);
  };

  // A plain menu's item, or a link picker's row, which stays open once picked.
  const choose = async (text: string) => {
    const item = await waitFor(() => {
      const found = [...document.querySelectorAll('[role^="menuitem"]')].find((element) =>
        element.textContent?.includes(text),
      );

      if (!found) throw new Error(`No menu item reads ${text}.`);

      return found;
    });

    await user.click(item);
  };

  const openDetails = async () => {
    await waitText('Design review');
    await user.click(one('.calendar-agenda-item[data-kind="event"]'));
    await waitFor(() =>
      expect(
        document.querySelector<HTMLTextAreaElement>('.form-modal textarea[name="title"]')?.value,
      ).toBe('Design review'),
    );
  };

  const press = (key: string) => user.keyboard(`{${key}}`);

  const focus = (selector: string) => act(() => one(selector).focus());

  const link = () =>
    user.click(find('.item-links button', (button) => button.textContent?.trim() === 'Link'));

  const agent = async () => {
    await user.click(
      find('.item-agent button', (button) => button.textContent?.trim() === 'Do with an agent'),
    );
    await screen.findAllByRole('menuitem');
  };

  return {
    ...view_,
    ...backend,
    queryClient,
    clickText,
    fill,
    choose,
    openDetails,
    press,
    focus,
    link,
    agent,
  };
};

it('week columns match their date headings and open their events', async () => {
  const page = await openCalendar({ view: 'week' });
  const dayShown = () => one('.calendar-content > .calendar-agenda time').getAttribute('datetime');

  await waitText('Design review');
  expect(
    [...document.querySelectorAll('.calendar-week .calendar-day-number')].map(
      (cell) => cell.textContent,
    ),
  ).toEqual(['15', '16', '17', '18', '19', '20', '21']);
  expect(document.querySelectorAll('.calendar-week-columns .calendar-agenda-day')).toHaveLength(7);
  expect(
    document.querySelectorAll('.calendar-week .calendar-month-cell[data-disabled]'),
  ).toHaveLength(0);

  const sunday = [
    ...document.querySelectorAll<HTMLElement>('.calendar-week .calendar-month-cell'),
  ].at(-1);

  if (!sunday) throw new Error('Sunday cell is missing.');

  await page.user.click(sunday);
  await waitFor(() => expect(dayShown()).toBe('2030-04-21'));
  page.focus('.calendar-week .calendar-month-cell[data-selected]');
  await page.press('ArrowRight');
  await waitFor(() => expect(dayShown()).toBe('2030-04-22'));
  await page.clickText('Previous week');
  await waitText('Design review');
  expect(
    document.querySelectorAll('.calendar-content > .calendar-agenda .calendar-agenda-day'),
  ).toHaveLength(1);
  await page.user.click(one('.calendar-week-columns .calendar-agenda-item[data-kind="event"]'));
  await waitFor(() => expect(document.querySelector('.form-modal.item-modal')).not.toBeNull());
});

for (const [date, numbers] of [
  ['2026-11-30', ['30', '1', '2', '3', '4', '5', '6']],
  ['2026-12-28', ['28', '29', '30', '31', '1', '2', '3']],
] as const) {
  it(`week keeps all dates selectable across the boundary at ${date}`, async () => {
    await openCalendar({ date, view: 'week' });

    expect(
      [...document.querySelectorAll('.calendar-week .calendar-day-number')].map(
        (cell) => cell.textContent,
      ),
    ).toEqual([...numbers]);
    expect(
      document.querySelectorAll('.calendar-week .calendar-month-cell[data-disabled]'),
    ).toHaveLength(0);
  });
}

it('Today shows only while today is out of view, and hands focus to the title', async () => {
  const page = await openCalendar({ date: new Date().toISOString().slice(0, 10) });

  const today = () =>
    [...document.querySelectorAll<HTMLElement>('.calendar-header button')].find(
      (button) => button.textContent?.trim() === 'Today',
    );

  await waitFor(() => expect(today()).toBeUndefined());
  await page.clickText('Next month');
  await waitFor(() => expect(today()).toBeDefined());
  act(() => today()?.focus());
  await page.press('Enter');
  await waitFor(() => expect(today()).toBeUndefined());
  expect(document.activeElement?.getAttribute('aria-label')).toEndWith(', jump to date');
});

it('keyboard changes the selected day and opens an agenda event', async () => {
  const page = await openCalendar();

  await waitText('Design review');
  page.focus('.calendar-month-cell[data-selected]');
  await page.press('ArrowRight');
  await waitFor(() =>
    expect(one('.calendar-agenda-day time').getAttribute('datetime')).toBe('2030-04-16'),
  );
  await page.press('ArrowLeft');
  await waitText('Design review');
  page.focus('.calendar-agenda-item[data-kind="event"]');
  await page.press('Enter');
  await waitFor(() => expect(document.querySelector('.form-modal.item-modal')).not.toBeNull());
});

it('failed event saves retain the draft and retry without starting an agent', async () => {
  const page = await openCalendar({ failSave: true });

  await page.openDetails();
  await page.fill('textarea[name="title"]', 'Updated review');
  await page.clickText('Save');
  await waitText('Fixture save conflict');
  expect(one<HTMLTextAreaElement>('textarea[name="title"]').value).toBe('Updated review');
  await page.clickText('Save');
  await waitFor(() => expect(document.querySelector('.form-modal')).toBeNull());
  expect(page.saved).toHaveLength(2);
  expect(page.saved[1]).toMatchObject({ title: 'Updated review', revision: 0 });
  expect(page.crons).toEqual([]);
  expect(page.chats).toEqual([]);
});

it('the new event form opens in the shared modal and gives focus back on close', async () => {
  const page = await openCalendar();

  page.focus('button[aria-label="New event"]');
  await page.clickText('New event');
  await waitFor(() => expect(document.querySelector('.form-modal.item-modal')).not.toBeNull());
  await page.clickText('Close');
  await waitFor(() => expect(document.querySelector('.form-modal')).toBeNull());
  await waitFor(() => expect(document.activeElement?.getAttribute('aria-label')).toBe('New event'));
  expect(page.saved).toEqual([]);
});

it('new event groups its fields, reuses searchable chat linking, and closes once saved', async () => {
  const page = await openCalendar();

  await page.clickText('New event');
  await waitFor(() => one('textarea[name="title"]'));
  expect(
    [...document.querySelectorAll('.form-modal [role="group"]')].map((group) =>
      group.getAttribute('aria-label'),
    ),
  ).toEqual(['Event details', 'Linked to this event']);
  await page.fill('textarea[name="title"]', 'Created review');
  await page.link();
  await waitFor(() => one('input[placeholder="Search todos and chats"]'));
  await page.fill('input[placeholder="Search todos and chats"]', 'Project notes');
  await page.choose('Project notes');
  // Esc clears the search first, then closes the picker, which stays open while it links.
  await page.user.clear(screen.getByRole('searchbox'));
  await page.press('Escape');
  await page.user.click(
    await screen.findByRole('button', { name: 'Remove link to Project notes' }),
  );
  expect(document.querySelectorAll('.item-links .link-chip')).toHaveLength(0);
  await page.link();
  await page.choose('Project notes');
  await page.press('Escape');
  await page.clickText('Add event');
  await waitFor(() => expect(document.querySelector('.form-modal')).toBeNull());
  expect(page.saved).toHaveLength(1);
  expect(page.saved[0]).toMatchObject({
    title: 'Created review',
    links: { conversationKeys: [fixtureProjectConversation.key] },
  });
  expect(page.chats).toEqual([]);
  expect(page.crons).toEqual([]);
});

for (const project of [false, true]) {
  it(`event Start chat opens the normal ${project ? 'project' : 'general'} composer without creating a chat`, async () => {
    const page = await openCalendar();

    await page.openDetails();
    await page.agent();
    await page.choose(project ? 'Fixture project' : 'General chat');
    await waitFor(() => expect(location()).toStartWith(project ? '/projects?' : '/chat?'));
    expect(search('link')).toBe(fixtureEvent.id);
    expect(search('project')).toBe(project ? '/fixture/project' : null);
    expect(page.chats).toEqual([]);
    expect(page.saved).toEqual([]);
  });
}

it('the event dialog links and removes chats in its draft and saves them together', async () => {
  const page = await openCalendar();

  await page.openDetails();
  await page.user.click(
    screen.getByRole('button', { name: 'Remove link to Wake up conversation' }),
  );
  await page.link();
  await page.choose('Project notes');
  await screen.findByRole('button', { name: 'Remove link to Project notes' });
  await page.press('Escape');
  expect(page.saved).toEqual([]);
  await page.clickText('Save');
  await waitFor(() => expect(page.saved).toHaveLength(1));
  expect(page.saved[0]).toMatchObject({
    revision: 0,
    links: { conversationKeys: [fixtureProjectConversation.key] },
  });
  expect(page.chats).toEqual([]);
});

it('the link picker offers a repeating todo once, as its open occurrence, marked once any of it is linked', async () => {
  const page = await openCalendar();
  const id = (letter: string) => `todo-${letter.repeat(8)}-1234-4234-8234-123456789abc`;
  const done = { title: 'Take the vitamins', completedAt: '2030-04-14T09:00:00.000Z' };

  act(() =>
    page.queryClient.setQueryData(DASHBOARD_KEY, {
      ...fixtureDashboard,
      todos: [
        { ...todo, ...done, id: id('a') },
        { ...todo, ...done, id: id('b'), series: id('a') },
        { ...todo, id: id('c'), title: 'Take the vitamins', series: id('a') },
        { ...todo, id: id('d'), title: 'Water the plants', completedAt: done.completedAt },
      ],
    }),
  );

  const offered = async () =>
    (await screen.findAllByRole('menuitemcheckbox'))
      .map((item) => item.textContent ?? '')
      .filter((text) => text.includes('Take the vitamins') || text.includes('Water the plants'));

  await page.clickText('New event');
  await page.link();
  expect(await offered()).toHaveLength(1);
  await page.choose('Take the vitamins');
  await screen.findByRole('button', { name: 'Remove link to Take the vitamins' });
  expect(await offered()).toEqual([expect.stringContaining('Linked')]);
});

it('a due todo opens its own dialog on the calendar', async () => {
  const page = await openCalendar({ view: 'agenda' });

  await waitText('Summarize supplied notes');
  await page.user.click(one('.calendar-agenda-item[data-kind="todo"]'));
  await waitFor(() =>
    expect(
      document.querySelector<HTMLTextAreaElement>('.form-modal textarea[name="title"]')?.value,
    ).toBe('Summarize supplied notes'),
  );
  expect(location()).toStartWith('/calendar?');
  await page.clickText('Close');
  await waitFor(() => expect(document.querySelector('.form-modal')).toBeNull());
  expect([page.saved, page.chats, page.crons]).toEqual([[], [], []]);
});

it('Home Assistant events show in the month with their own kind and open read-only', async () => {
  const page = await openCalendar({ home: true, date: '2030-04-16' });

  await waitText('Dentist');

  const chips = [...document.querySelectorAll<HTMLElement>('.calendar-day-item[data-kind="home"]')];
  const dentist = chips.find((chip) => chip.textContent?.includes('Dentist'));

  expect({
    days: chips.map(
      (chip) =>
        `${chip.closest('.calendar-month-cell')?.querySelector('.calendar-day-number')?.textContent} ${chip.querySelector('.calendar-day-title')?.textContent}`,
    ),
    legend: [...document.querySelectorAll('.calendar-legend li')].map((item) => item.textContent),
    kind: dentist?.style.getPropertyValue('--calendar-kind'),
    tip: dentist?.title,
    notice: document.body.textContent?.includes("Couldn't read Work from Home Assistant."),
    agenda: one('.calendar-agenda-item[data-kind="home"]').textContent,
  }).toEqual({
    days: ['16 Dentist', '17 Lake trip', '18 Lake trip'],
    legend: ['Event', 'Due todo', 'Wakes', 'Agent run'],
    kind: calendarLook(HOME_CALENDAR, (color) => color).color,
    tip: '2:00 PM · Dentist · Family',
    notice: true,
    agenda: 'Dentist2:00 PM · Family · Main Street',
  });
  await page.user.click(one('.calendar-agenda-item[data-kind="home"]'));
  await waitText('Bring the insurance card.');

  const dialog = one('.home-event-modal');

  expect({
    title: dialog.querySelector('h2')?.textContent,
    facts: [...dialog.querySelectorAll('.planning-links li')].map((item) => item.textContent),
    editable: dialog.querySelectorAll('input, textarea').length,
    location: location(),
  }).toEqual({
    title: 'Dentist',
    facts: ['Apr 16 · 2:00 PM to 3:00 PM', 'Family · Home Assistant', 'Main Street'],
    editable: 0,
    location: expect.stringContaining('home='),
  });

  await page.agent();
  await page.choose('General chat');
  await waitFor(() => expect(location()).toStartWith('/chat?'));
  expect({ link: search('link'), prompt: search('prompt') }).toEqual({
    link: null,
    prompt: expect.stringContaining('Dentist'),
  });
  expect([page.saved, page.chats, page.crons]).toEqual([[], [], []]);
});

const chipLabels = (root: string) =>
  [...document.querySelectorAll(`${root} .property-chip`)].map((chip) => [
    chip.getAttribute('aria-label'),
    chip.hasAttribute('data-empty'),
  ]);

const chooseReminder = async (
  page: Awaited<ReturnType<typeof openCalendar>>,
  root: string,
  label: string,
) => {
  await page.user.click(
    find(`${root} .property-chip`, (chip) =>
      Boolean(chip.getAttribute('aria-label')?.startsWith('Remind me')),
    ),
  );
  await waitFor(() => one('.reminder-choices'));
  await page.user.click(
    find('.reminder-choices label', (row) => row.textContent?.trim() === label),
  );
};

it('an event’s Remind me chip shows the default faintly and saves its own lead', async () => {
  const page = await openCalendar();

  await page.openDetails();
  expect(chipLabels('.form-modal')).toContainEqual(['Remind me: 15 min before', true]);

  await chooseReminder(page, '.form-modal', '30 min before');
  await page.press('Escape');
  await waitFor(() =>
    expect(chipLabels('.form-modal')).toContainEqual(['Remind me: 30 min before', false]),
  );
  await page.clickText('Save');
  await waitFor(() => expect(page.saved).toHaveLength(1));
  expect(page.saved[0]).toMatchObject({ reminder: '30m', revision: 0 });
});

it('a Home Assistant event keeps its Remind me choice in Visor, and shows it on the calendar', async () => {
  const page = await openCalendar({ home: true, date: '2030-04-16' });

  await waitText('Dentist');
  await page.user.click(one('.calendar-agenda-item[data-kind="home"]'));
  await waitFor(() => one('.home-event-modal'));
  expect(chipLabels('.home-event-modal')).toEqual([['Remind me: 15 min before', true]]);

  await chooseReminder(page, '.home-event-modal', '1 hour before');
  await waitFor(() => expect(page.saved).toHaveLength(1));
  expect(page.saved[0]).toEqual({
    id: 'calendar.family|dentist|2030-04-16T14:00:00.000Z',
    reminder: '1h',
    at: '2030-04-16T14:00:00.000Z',
  });
  await waitFor(() =>
    expect(
      document
        .querySelector('.calendar-agenda-item[data-kind="home"] .calendar-reminder')
        ?.getAttribute('aria-label'),
    ).toBe('Reminder 1 hour before'),
  );
});

it('a new event can go to one of the agent’s writable Google calendars, without Visor’s links', async () => {
  const page = await openCalendar({ google: true });
  const problem = () => document.querySelector('.form-modal-problem')?.textContent;

  await page.clickText('New event');
  await waitFor(() => one('.form-modal .property-chip[aria-label="Calendar: Visor"]'));
  // A fresh draft doesn't scold; it says what's missing once something changed.
  expect(problem()).toBeUndefined();
  await page.fill('textarea[name="title"]', ' ');
  await waitFor(() => expect(problem()).toBe('Add a title, valid dates and valid links.'));
  await page.fill('textarea[name="title"]', 'Haircut');
  await page.user.click(one('.form-modal .property-chip[aria-label="Calendar: Visor"]'));
  await waitFor(() => one('.reminder-choices'));
  expect(
    [...document.querySelectorAll('.reminder-choices label')].map((row) => row.textContent?.trim()),
  ).toEqual(['Visor', 'Agent']);
  await page.user.click(
    find('.reminder-choices label', (row) => row.textContent?.trim() === 'Agent'),
  );
  await page.press('Escape');
  await waitFor(() => {
    one('.form-modal .property-chip[aria-label="Calendar: Agent"]');
    expect(document.querySelector('.item-links')).toBeNull();
  });
  await page.clickText('Add event');
  await waitFor(() => expect(page.saved).toHaveLength(1));
  expect(page.saved[0]).toMatchObject({
    google: { calendar: 'agent@example.com', title: 'Haircut', time: { kind: 'timed' } },
  });
});

it('a Google event shows in the month and opens read-only, with a link back to Google', async () => {
  const page = await openCalendar({ google: true, date: '2030-04-18' });

  await waitText('Quarterly review');
  // The owner's calendar shows in the color Google gives it.
  await waitFor(() =>
    expect(
      document
        .querySelector<HTMLElement>('.calendar-agenda-item[data-kind="google"]')
        ?.style.getPropertyValue('--calendar-kind'),
    ).toBe('#f691b2'),
  );
  await page.user.click(one('.calendar-agenda-item[data-kind="google"]'));
  await waitFor(() => one('.home-event-modal'));

  const dialog = one('.home-event-modal');

  expect({
    facts: [...dialog.querySelectorAll('.planning-links li')].map((item) => item.textContent),
    link: [...dialog.querySelectorAll('a')].find((link) =>
      link.textContent?.includes('Open in Google Calendar'),
    )?.href,
    editable: dialog.querySelectorAll('input, textarea').length,
  }).toEqual({
    facts: ['Apr 18 · 10:00 AM to 11:00 AM', 'Chad · Google'],
    link: 'https://calendar.google.com/calendar/event?eid=review',
    editable: 0,
  });

  // An invite's HTML keeps its link, shows where it goes, and loses its script and handler.
  const description = one('.home-event-modal .rich-text');

  expect([
    description.innerHTML.includes('script') || description.innerHTML.includes('onclick'),
    description.textContent,
    description.querySelector('a')?.getAttribute('rel'),
  ]).toEqual([
    false,
    'Numbers first.Join the call (meet.example.test)',
    'noopener noreferrer nofollow',
  ]);

  // Keyboard focus shows the full address in the tooltip.
  await page.press('Tab');
  act(() => description.querySelector('a')?.focus());
  await waitFor(() =>
    expect(document.querySelector('.button-tooltip')?.textContent).toBe(
      'https://meet.example.test/q2',
    ),
  );

  // The agent's prompt gets the invite as plain text, its link written out.
  await page.agent();
  await page.choose('General chat');
  await waitFor(() => expect(location()).toStartWith('/chat?'));
  expect(search('prompt')).toEndWith(
    '\nNumbers first.\nJoin the call (https://meet.example.test/q2)',
  );
});

it('an open draft survives an event refresh and saves the current revision', async () => {
  const page = await openCalendar({ view: 'agenda' });

  await page.openDetails();
  await page.fill('.form-modal textarea[name="title"]', 'My edit');
  page.reviseEvent();
  await act(() => page.queryClient.invalidateQueries({ queryKey: CALENDAR_KEY }));
  await waitText('Changed elsewhere');
  await page.clickText('Save');
  await waitFor(() => expect(page.saved).toHaveLength(1));
  expect(page.saved[0]).toMatchObject({ title: 'My edit', revision: fixtureEvent.revision + 1 });
  await waitFor(() => expect(document.querySelector('.form-modal')).toBeNull());
  await waitText('My edit');
});

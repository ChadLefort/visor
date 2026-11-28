import { afterEach, expect, test } from 'bun:test';

import type {
  CalendarStyle,
  GoogleCalendarEvent,
  GoogleEventInput,
} from '@visor/shared/calendar-sources';

import type { GoogleCalendar } from '~/server/google/calendar';

import { fixtureEvents, openCalendarFixture } from './calendar.fixture';
import { createGoogleEvents } from './google-events';
import { createCalendarSources } from './sources';

const range = { start: '2026-03-08', end: '2026-03-09', timeZone: 'UTC' };
const cleanups: (() => Promise<void>)[] = [];

afterEach(async () => {
  for (const close of cleanups.splice(0).reverse()) await close();
});

const AGENT: GoogleCalendar = { id: 'agent@example.com', name: 'Agent', writable: true };
const OWNER: GoogleCalendar = { id: 'owner@example.com', name: 'Chell', writable: false };

const googleEvent = (calendar: GoogleCalendar, title: string): GoogleCalendarEvent => ({
  id: `google:${calendar.id}|${title}`,
  calendar: { id: calendar.id, name: calendar.name },
  title,
  time: { kind: 'timed', start: '2026-03-08T15:00:00.000Z', end: '2026-03-08T16:00:00.000Z' },
});

// Google through a stub: two calendars, the owner's failing on request, and what's inserted.
const fakeGoogle = (failing: string[] = []) => {
  const asked: string[] = [];
  const inserted: GoogleEventInput[] = [];

  return {
    asked,
    inserted,
    source: {
      configured: async () => true,
      client: {
        calendars: async () => {
          asked.push('calendars');

          return [AGENT, OWNER];
        },
        events: async (calendar: GoogleCalendar) => {
          asked.push(calendar.id);

          if (failing.includes(calendar.id)) throw new Error('forbidden');

          return [googleEvent(calendar, `${calendar.name}’s event`)];
        },
        insert: async (calendar: GoogleCalendar, input: GoogleEventInput, id: string) => {
          inserted.push(input);

          return { ...googleEvent(calendar, input.title), id: `google:${calendar.id}|${id}` };
        },
      },
    },
  };
};

const noHome = { configured: async () => false, calendars: async () => [], events: async () => [] };

const sourcesWith = (
  google: ReturnType<typeof fakeGoogle>,
  settings: { hidden?: string[]; newEvents?: string; styles?: Record<string, CalendarStyle> } = {},
) =>
  createCalendarSources({
    events: async () => fixtureEvents(),
    home: noHome,
    google: google.source,
    hidden: async () => settings.hidden ?? [],
    newEvents: async () => settings.newEvents,
    styles: async () => settings.styles,
  });

test('reads every Google calendar the agent sees beside Visor’s, once for everyone asking', async () => {
  const google = fakeGoogle();
  const sources = sourcesWith(google);

  const [read] = await Promise.all([sources.read(range), sources.read(range)]);

  expect(read.events).toEqual(fixtureEvents());
  expect(read.google?.map((event) => event.title)).toEqual(['Agent’s event', 'Chell’s event']);
  expect(read.googleError).toBeUndefined();
  expect(google.asked).toEqual(['calendars', AGENT.id, OWNER.id]);
});

test('a Google calendar that fails is named, and the rest still show', async () => {
  const read = await sourcesWith(fakeGoogle([OWNER.id])).read(range);

  expect(read.events).toEqual(fixtureEvents());
  expect(read.google?.map((event) => event.title)).toEqual(['Agent’s event']);
  expect(read.googleError).toBe("Couldn't read Chell from Google.");

  const down = fakeGoogle();

  down.source.client.calendars = async () => Promise.reject(new Error('token revoked'));
  expect(await sourcesWith(down).read(range)).toMatchObject({
    events: fixtureEvents(),
    google: [],
    googleError: "Google's calendars couldn't be read: token revoked",
  });
});

test('without a Google connection nothing is asked of it', async () => {
  const google = fakeGoogle();

  google.source.configured = async () => false;
  expect((await sourcesWith(google).read(range)).google).toEqual([]);
  expect(google.asked).toEqual([]);
});

test('hidden calendars stay out of the read, but the heartbeat’s read and the list keep them', async () => {
  const google = fakeGoogle();

  const sources = sourcesWith(google, {
    hidden: ['pi', `google:${OWNER.id}`, 'google:gone@example.com'],
    newEvents: `google:${OWNER.id}`,
  });

  const read = await sources.read(range);

  expect(read.events).toEqual([]);
  expect(read.google?.map((event) => event.title)).toEqual(['Agent’s event']);
  expect((await sources.readAll(range)).google).toHaveLength(2);
  expect(await sources.calendars()).toEqual({
    calendars: [
      { key: 'pi', source: 'pi', name: 'Visor', writable: true, hidden: true },
      { key: `google:${AGENT.id}`, source: 'google', name: 'Agent', writable: true, hidden: false },
      { key: `google:${OWNER.id}`, source: 'google', name: 'Chell', writable: false, hidden: true },
    ],
    // The owner's read-only calendar can't take new events, so they go to Visor.
    newEvents: 'pi',
    errors: [],
  });
  expect(
    (await sourcesWith(google, { newEvents: `google:${AGENT.id}` }).calendars()).newEvents,
  ).toBe(`google:${AGENT.id}`);
});

test("the list carries Google's color for a calendar and the owner's own style over it", async () => {
  const google = fakeGoogle();

  google.source.client.calendars = async () => [AGENT, { ...OWNER, color: '#f691b2' }];

  const list = await sourcesWith(google, {
    styles: { [`google:${AGENT.id}`]: { color: 'green', icon: 'briefcase' } },
  }).calendars();

  expect(list.calendars.map(({ key, color, style }) => ({ key, color, style }))).toEqual([
    { key: 'pi', color: undefined, style: undefined },
    { key: `google:${AGENT.id}`, color: undefined, style: { color: 'green', icon: 'briefcase' } },
    { key: `google:${OWNER.id}`, color: '#f691b2', style: undefined },
  ]);
});

test('a new Google event goes to a writable calendar, with its reminder kept in Visor', async () => {
  const { externalReminders, close } = await openCalendarFixture();
  const google = fakeGoogle();
  const sources = sourcesWith(google);

  cleanups.push(close);

  const events = createGoogleEvents({
    sources,
    client: google.source.client,
    reminders: externalReminders,
  });

  const input: GoogleEventInput = {
    calendar: AGENT.id,
    title: 'Haircut',
    body: '',
    time: {
      kind: 'timed',
      start: '2026-03-08T15:00:00.000Z',
      end: '2026-03-08T15:30:00.000Z',
      timeZone: 'America/Chicago',
    },
    reminder: '30m',
  };

  const { id } = await events.createGoogleEvent(input);

  expect(id).toMatch(new RegExp(`^google:${AGENT.id}\\|[0-9a-v]{5,}$`));
  expect(google.inserted).toEqual([input]);
  expect(await externalReminders.read()).toEqual({ [id]: '30m' });

  await expect(events.createGoogleEvent({ ...input, calendar: OWNER.id })).rejects.toThrow(
    'Choose a Google calendar Visor can add events to.',
  );
  await expect(events.createGoogleEvent({ ...input, calendar: 'nobody' })).rejects.toThrow(
    'Choose a Google calendar',
  );
  expect(google.inserted).toHaveLength(1);
});

test("a reminder that can't be kept leaves no Google event behind", async () => {
  const { externalReminders, close } = await openCalendarFixture();
  const google = fakeGoogle();

  cleanups.push(close);

  const events = createGoogleEvents({
    sources: sourcesWith(google),
    client: google.source.client,
    reminders: {
      set: async () => {
        throw new Error('The reminder was not saved.');
      },
    },
  });

  await expect(
    events.createGoogleEvent({
      calendar: AGENT.id,
      title: 'Haircut',
      body: '',
      time: { kind: 'all-day', startDate: '2026-03-08', endDate: '2026-03-09' },
      reminder: '30m',
    }),
  ).rejects.toThrow('The reminder was not saved.');
  expect(google.inserted).toEqual([]);
  expect(await externalReminders.read()).toEqual({});
});

test('a hidden source keeps all its calendars out, new ones too, and new events go to Visor', async () => {
  const google = fakeGoogle();
  const later: GoogleCalendar = { id: 'later@example.com', name: 'Added later', writable: true };

  google.source.client.calendars = async () => [AGENT, OWNER, later];

  const sources = sourcesWith(google, {
    hidden: ['google', `google:${OWNER.id}`],
    newEvents: `google:${AGENT.id}`,
  });

  expect((await sources.read(range)).google).toEqual([]);
  expect((await sources.read(range)).events).toEqual(fixtureEvents());
  expect((await sources.readAll(range)).google).toHaveLength(3);

  const list = await sources.calendars();

  expect(list.calendars.map(({ key, hidden }) => [key, hidden])).toEqual([
    ['pi', false],
    [`google:${AGENT.id}`, true],
    [`google:${OWNER.id}`, true],
    [`google:${later.id}`, true],
  ]);
  expect(list.newEvents).toBe('pi');
});

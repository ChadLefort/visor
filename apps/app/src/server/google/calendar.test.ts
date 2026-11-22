import { expect, test } from 'bun:test';

import { createGoogleCalendar } from './calendar';
import type { GwsRunner } from './gws';

// gws as a stub: answers by command, recording every call's arguments.
const stubGws = (answers: Record<string, unknown>) => {
  const calls: string[][] = [];

  const gws: GwsRunner = async (args) => {
    calls.push(args);

    const answer = answers[args.slice(0, 3).join(' ')];

    if (answer instanceof Error) throw answer;

    return typeof answer === 'string' ? answer : JSON.stringify(answer ?? {});
  };

  return { gws, calls };
};

const params = (args: string[] | undefined) =>
  JSON.parse(args?.[(args?.indexOf('--params') ?? 0) + 1] ?? '{}');

const body = (args: string[] | undefined) =>
  JSON.parse(args?.[(args?.indexOf('--json') ?? 0) + 1] ?? '{}');

const agent = { id: 'agent@example.com', name: 'Agent', writable: true };

test('lists the calendars the agent sees, by name, and which it may add to', async () => {
  const { gws } = stubGws({
    'calendar calendarList list': {
      items: [
        { id: 'agent@example.com', summary: 'agent@example.com', accessRole: 'owner' },
        {
          id: 'owner@example.com',
          summary: 'Chell',
          summaryOverride: 'Chell’s',
          accessRole: 'reader',
          backgroundColor: '#F691B2',
        },
        {
          id: 'team@group.calendar.google.com',
          summary: 'Team',
          accessRole: 'writer',
          backgroundColor: 'red; background: url(x)',
        },
        { id: 'busy@example.com', accessRole: 'freeBusyReader' },
      ],
    },
  });

  // Google's color comes along only as #rrggbb.
  expect(await createGoogleCalendar(gws).calendars()).toEqual([
    { id: 'agent@example.com', name: 'agent@example.com', writable: true },
    { id: 'owner@example.com', name: 'Chell’s', writable: false, color: '#f691b2' },
    { id: 'team@group.calendar.google.com', name: 'Team', writable: true },
    { id: 'busy@example.com', name: 'busy@example.com', writable: false },
  ]);
});

test("reads a calendar's events for a range, leaving out cancelled and unreadable ones", async () => {
  const { gws, calls } = stubGws({
    'calendar events list': {
      items: [
        {
          id: 'dentist',
          summary: ' Dentist ',
          location: 'Main Street',
          htmlLink: 'https://calendar.google.com/calendar/event?eid=1',
          start: { dateTime: '2026-11-08T09:00:00-06:00', timeZone: 'America/Chicago' },
          end: { dateTime: '2026-11-08T10:00:00-06:00' },
        },
        { id: 'trip', start: { date: '2026-11-09' }, end: { date: '2026-11-11' } },
        { id: 'gone', status: 'cancelled', start: { date: '2026-11-09' } },
        { id: 'odd', start: { date: 'soon' } },
        { id: 'sneaky', htmlLink: 'javascript:alert(1)', start: { date: '2026-11-12' } },
      ],
    },
  });

  const events = await createGoogleCalendar(gws).events(
    agent,
    new Date('2026-11-08T00:00:00Z'),
    new Date('2026-11-15T00:00:00Z'),
  );

  expect(events).toEqual([
    {
      id: 'google:agent@example.com|dentist',
      calendar: { id: 'agent@example.com', name: 'Agent' },
      title: 'Dentist',
      location: 'Main Street',
      link: 'https://calendar.google.com/calendar/event?eid=1',
      time: { kind: 'timed', start: '2026-11-08T15:00:00.000Z', end: '2026-11-08T16:00:00.000Z' },
    },
    {
      id: 'google:agent@example.com|trip',
      calendar: { id: 'agent@example.com', name: 'Agent' },
      title: 'Untitled event',
      time: { kind: 'all-day', startDate: '2026-11-09', endDate: '2026-11-11' },
    },
    {
      id: 'google:agent@example.com|sneaky',
      calendar: { id: 'agent@example.com', name: 'Agent' },
      title: 'Untitled event',
      time: { kind: 'all-day', startDate: '2026-11-12', endDate: '2026-11-13' },
    },
  ]);
  expect(params(calls[0])).toEqual({
    calendarId: 'agent@example.com',
    timeMin: '2026-11-08T00:00:00.000Z',
    timeMax: '2026-11-15T00:00:00.000Z',
    singleEvents: true,
    orderBy: 'startTime',
    maxResults: 2500,
  });
});

test('adds a timed event in its time zone and an all-day one by its dates', async () => {
  const created = {
    id: 'new',
    summary: 'Haircut',
    start: { dateTime: '2026-11-08T15:00:00Z' },
    end: { dateTime: '2026-11-08T15:30:00Z' },
  };

  const { gws, calls } = stubGws({ 'calendar events insert': created });
  const google = createGoogleCalendar(gws);

  const event = await google.insert(
    agent,
    {
      calendar: agent.id,
      title: 'Haircut',
      body: 'Beat traffic.',
      location: 'Main Street barbers',
      time: {
        kind: 'timed',
        start: '2026-11-08T15:00:00.000Z',
        end: '2026-11-08T15:30:00.000Z',
        timeZone: 'America/Chicago',
      },
    },
    'haircut1',
  );

  await google.insert(
    agent,
    {
      calendar: agent.id,
      title: 'Trip',
      body: '',
      time: { kind: 'all-day', startDate: '2026-11-09', endDate: '2026-11-11' },
    },
    'trip1',
  );

  expect(event?.id).toBe('google:agent@example.com|new');
  expect(params(calls[0])).toEqual({ calendarId: 'agent@example.com' });
  expect(calls.map(body)).toEqual([
    {
      summary: 'Haircut',
      description: 'Beat traffic.',
      location: 'Main Street barbers',
      start: { dateTime: '2026-11-08T15:00:00.000Z', timeZone: 'America/Chicago' },
      end: { dateTime: '2026-11-08T15:30:00.000Z', timeZone: 'America/Chicago' },
      id: 'haircut1',
    },
    { summary: 'Trip', start: { date: '2026-11-09' }, end: { date: '2026-11-11' }, id: 'trip1' },
  ]);
});

test('says when gws fails or answers with something else', async () => {
  const failing = createGoogleCalendar(
    stubGws({ 'calendar calendarList list': new Error('insufficient scope') }).gws,
  );

  await expect(failing.calendars()).rejects.toThrow('insufficient scope');
  await expect(
    createGoogleCalendar(stubGws({ 'calendar calendarList list': 'Signed out.' }).gws).calendars(),
  ).rejects.toThrow('something other than JSON');
  await expect(
    createGoogleCalendar(
      stubGws({ 'calendar calendarList list': { items: 'none' } }).gws,
    ).calendars(),
  ).rejects.toThrow();
});

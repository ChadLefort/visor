import type { Application } from '@/server/runtime/application';

import { type DemoClock, demoClock, type DemoTime, eventsBetween, MINUTE } from './calendar';

/** Where the demo says its Home Assistant is; nothing answers there but the fixture below. */
const DEMO_HOME = 'http://home.invalid:8123';

// The office's shared calendars: the team's meetings, releases, on-call and office days.
const CALENDARS = [
  { entity_id: 'calendar.releases', name: 'Releases' },
  { entity_id: 'calendar.work', name: 'Work' },
  { entity_id: 'calendar.on_call', name: 'On-call' },
  { entity_id: 'calendar.office', name: 'Office' },
];

type DemoEvent = {
  uid: string;
  summary: string;
  location?: string;
  description?: string;
  start: DemoTime;
  end: DemoTime;
};

const STANDUP_MINUTES = 25;

// A release check soon, the release window tomorrow evening and a code freeze.
const releaseEvents = ({ at, date, timeZone }: DemoClock): DemoEvent[] => {
  // Tomorrow evening, whenever the demo starts.
  const evening = (minutes: number) =>
    new Date(date.add({ days: 1 }).toDate(timeZone).getTime() + minutes * MINUTE).toISOString();

  return [
    {
      uid: 'demo-release-check',
      summary: 'Mandatory fun go/no-go',
      location: 'Video call',
      start: { dateTime: at(10) },
      end: { dateTime: at(40) },
    },
    {
      uid: 'demo-release-window',
      summary: 'Release window: Test Chambers 4.12',
      location: '#releases',
      start: { dateTime: evening(19 * 60) },
      end: { dateTime: evening(20 * 60 + 30) },
    },
    {
      uid: 'demo-freeze',
      summary: 'Code freeze for 4.13',
      start: { date: date.add({ days: 3 }).toString() },
      end: { date: date.add({ days: 5 }).toString() },
    },
  ];
};

// Timed from when the demo starts, so the standup and release check are coming up while it's
// fresh: the standup has a 30 minute reminder and the check the default 15.
const demoEvents = (startedAt: number): Record<string, DemoEvent[]> => {
  const clock = demoClock(startedAt);
  const { date, at } = clock;

  return {
    'calendar.work': [
      {
        uid: 'demo-standup',
        summary: 'Enrichment standup',
        location: 'Video call',
        description: 'Yesterday, today and anything in the way.',
        start: { dateTime: at(STANDUP_MINUTES) },
        end: { dateTime: at(STANDUP_MINUTES + 15) },
      },
    ],
    'calendar.releases': releaseEvents(clock),
    'calendar.on_call': [
      {
        uid: 'demo-on-call',
        summary: 'Neurotoxin watch: Chell',
        start: { date: date.add({ days: 2 }).toString() },
        end: { date: date.add({ days: 3 }).toString() },
      },
    ],
    'calendar.office': [
      {
        uid: 'demo-office-day',
        summary: 'Team office day',
        start: { date: date.add({ days: 1 }).toString() },
        end: { date: date.add({ days: 2 }).toString() },
      },
    ],
  };
};

const homeFetch = (events: Record<string, DemoEvent[]>) =>
  (async (input: string | URL | Request) => {
    const url = new URL(input instanceof Request ? input.url : String(input));

    if (url.pathname === '/api/config')
      return Response.json({ location_name: 'Aperture Enrichment Center', version: '2026.11.0' });

    if (url.pathname === '/api/calendars') return Response.json(CALENDARS);

    if (url.pathname.startsWith('/api/calendars/')) {
      const id = decodeURIComponent(url.pathname.slice('/api/calendars/'.length));
      const start = Date.parse(url.searchParams.get('start') ?? '');
      const end = Date.parse(url.searchParams.get('end') ?? '');

      return Response.json(eventsBetween(events[id] ?? [], start, end));
    }

    if (url.pathname === '/api/states' || url.pathname === '/api/services')
      return Response.json([]);

    return Response.json({ message: 'Not in the demo office' }, { status: 404 });
  }) as typeof fetch;

/**
 * The office's Home Assistant with its work calendars, answering only the calls Visor makes, and how
 * to connect the demo to it as Connectors would, with the standup's reminder kept in Visor.
 */
export const createDemoHome = (startedAt = Date.now()) => ({
  fetch: homeFetch(demoEvents(startedAt)),
  seed: async (app: Application) => {
    await app.homeAssistant.save({ url: DEMO_HOME, token: 'demo-home-assistant-token' });

    const start = new Date(startedAt + STANDUP_MINUTES * MINUTE).toISOString();

    await app.calendar.setExternalReminder({
      id: `calendar.work|demo-standup|${start}`,
      reminder: '30m',
      at: start,
    });
  },
});

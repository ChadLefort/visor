import * as z from 'zod/mini';

import type { GwsRunner } from '~/server/google/gws';
import type { Application } from '~/server/runtime/application';

import { demoClock, type DemoTime, eventsBetween } from './calendar';

const AGENT = 'visor.agent@aperture.example';
const OWNER = 'chell.johnson@aperture.example';

type DemoEvent = {
  id: string;
  summary: string;
  location?: string;
  description?: string;
  htmlLink: string;
  start: DemoTime;
  end: DemoTime;
};

// The agent's own calendar, which it can add to, and the owner's, shared with it to read, each in
// the color Google gives it.
const CALENDARS = [
  {
    id: AGENT,
    summary: 'Visor agent',
    accessRole: 'owner',
    primary: true,
    backgroundColor: '#9fe1e7',
  },
  { id: OWNER, summary: 'Chell Johnson', accessRole: 'reader', backgroundColor: '#f691b2' },
];

const link = (id: string) => `https://calendar.google.com/calendar/event?eid=${id}`;

const demoEvents = (startedAt: number): Record<string, DemoEvent[]> => {
  const { timeZone, date, at } = demoClock(startedAt);

  return {
    [AGENT]: [
      {
        id: 'demo-certificate',
        summary: 'Renew the API certificate',
        description: 'The certificate for api.aperture.example expires at the end of the week.',
        htmlLink: link('demo-certificate'),
        start: { date: date.add({ days: 2 }).toString() },
        end: { date: date.add({ days: 3 }).toString() },
      },
    ],
    [OWNER]: [
      {
        id: 'demo-one-on-one',
        summary: '1:1 with Caroline',
        location: 'Video call',
        htmlLink: link('demo-one-on-one'),
        start: { dateTime: at(90), timeZone },
        end: { dateTime: at(150), timeZone },
      },
      {
        id: 'demo-design-review',
        summary: 'Design review: saved carts',
        location: 'Relaxation vault',
        htmlLink: link('demo-design-review'),
        start: { dateTime: at(26 * 60), timeZone },
        end: { dateTime: at(27 * 60), timeZone },
      },
    ],
  };
};

const TimeSchema = z.object({
  dateTime: z.optional(z.string()),
  date: z.optional(z.string()),
  timeZone: z.optional(z.string()),
});

const ParamsSchema = z.object({
  calendarId: z.optional(z.string()),
  timeMin: z.optional(z.string()),
  timeMax: z.optional(z.string()),
});

const BodySchema = z.object({
  summary: z.string(),
  location: z.optional(z.string()),
  description: z.optional(z.string()),
  start: TimeSchema,
  end: TimeSchema,
});

// What follows a flag like --params or --json, as JSON.
const flag = (args: string[], name: string): unknown => {
  const index = args.indexOf(name);

  return index === -1 ? {} : JSON.parse(args[index + 1] ?? '{}');
};

// Google's sign-in, which hands out a token for the demo's saved login.
const demoSignIn = (async (input: string | URL | Request) =>
  new URL(input instanceof Request ? input.url : String(input)).pathname === '/token'
    ? Response.json({ access_token: 'demo-google-token', expires_in: 3600 })
    : Response.json({
        email: AGENT,
        scope: 'https://www.googleapis.com/auth/calendar',
      })) as typeof fetch;

/** Saves the demo login, as pasting `gws auth export` under Connectors would. */
const saveDemoLogin = (app: Application) =>
  app.google.save({
    credentials: JSON.stringify({
      client_id: 'demo.apps.googleusercontent.com',
      client_secret: 'demo-secret',
      refresh_token: 'demo-refresh',
    }),
  });

/** The agent's Google account as gws would answer for it: two calendars, a few events, and adding one. */
export const createDemoGoogle = (startedAt = Date.now()) => {
  const events = demoEvents(startedAt);
  let added = 0;

  const gws: GwsRunner = async (args) => {
    const command = args.slice(0, 3).join(' ');
    const params = ParamsSchema.parse(flag(args, '--params'));
    const calendar = params.calendarId ?? '';

    if (command === 'calendar calendarList list') return JSON.stringify({ items: CALENDARS });

    if (command === 'calendar events list') {
      const from = Date.parse(params.timeMin ?? '');
      const to = Date.parse(params.timeMax ?? '');

      return JSON.stringify({ items: eventsBetween(events[calendar] ?? [], from, to) });
    }

    if (command === 'calendar events insert') {
      added += 1;

      const event = {
        ...BodySchema.parse(flag(args, '--json')),
        id: `demo-added-${added}`,
        htmlLink: link(`demo-added-${added}`),
      };

      events[calendar] = [...(events[calendar] ?? []), event];

      return JSON.stringify(event);
    }

    throw new Error(`The demo's Google account doesn't answer \`gws ${args.join(' ')}\`.`);
  };

  return {
    gws,
    fetch: demoSignIn,
    seed: saveDemoLogin,
  };
};

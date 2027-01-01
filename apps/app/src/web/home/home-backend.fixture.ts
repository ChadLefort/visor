import type { FrameForecast } from '@visor/frame-shared/wire/frame';
import type { Ticket } from '@visor/shared/chats/ticket';
import type { Dashboard } from '@visor/shared/home/dashboard';
import { dashboard, generalTicket } from '@visor/shared/home/dashboard.fixture';
import type { HomeCard } from '@visor/shared/home/home-cards';
import type { ServerCard, ServersOverview } from '@visor/shared/integrations/beszel';
import type { LinkedNow } from '@visor/shared/link/link';
import type { ViewId } from '@visor/shared/navigation/views';
import type { NeedDismissal } from '@visor/shared/needs-you/needs-you-dismissals';
import { TodoInputSchema } from '@visor/shared/todos/todo-list';
import type { Todo } from '@visor/shared/todos/todo-list';
import { todo } from '@visor/shared/todos/todo.fixture';

import { fixtureEvent } from '~/web/calendar/event.fixture';
import { cronFixture } from '~/web/crons/sidebar-conversations.fixture';
import { answerNeeds } from '~/web/tickets/needs-backend.fixture';

export const MINUTE = 60_000;

export const noonZone = () => {
  const offset = 12 - new Date().getUTCHours();

  return offset >= 0 ? `Etc/GMT-${offset}` : `Etc/GMT+${-offset}`;
};

const ticket = (key: string, status: Ticket['status'], updatedAt: string): Ticket => ({
  ...generalTicket,
  key,
  source: 'jira',
  kind: 'coding',
  summary: `Fix ${key}`,
  status,
  stage: 'implement',
  updatedAt,
});

const wordier = (ticket: Ticket): Ticket => {
  if (ticket.key === 'PROJ-1') {
    return {
      ...ticket,
      question: 'Should the retry wait for the queue to drain before it starts?',
    };
  }

  if (ticket.key === 'PROJ-2') {
    return { ...ticket, blocker: 'The staging database refused the migration with a lock timeout' };
  }

  return ticket;
};

const seed = (
  now: number,
  homeAssistant: boolean,
  todos = true,
  extra: Todo[] = [],
): Dashboard => ({
  ...dashboard,
  tickets: [
    ticket('PROJ-1', 'waiting', '2026-01-01T00:00:00.000Z'),
    ticket('PROJ-2', 'blocked', '2026-01-02T00:00:00.000Z'),
    ticket('PROJ-3', 'approval', '2026-01-03T00:00:00.000Z'),
    ticket('PROJ-4', 'waiting', '2026-01-04T00:00:00.000Z'),
    ticket('PROJ-5', 'blocked', '2026-01-05T00:00:00.000Z'),
    ticket('PROJ-6', 'waiting', '2026-01-06T00:00:00.000Z'),
  ],
  chats: [{ ...generalTicket, key: 'chat-briefing', kind: 'chat', status: 'completed' }],
  crons: [
    {
      ...cronFixture,
      nextRunAt: new Date(now + 120 * MINUTE).toISOString(),
      runs: [
        { at: new Date(now - 60 * MINUTE).toISOString(), status: 'started', chat: 'chat-briefing' },
      ],
    },
  ],
  upcoming: {
    events: [
      {
        ...fixtureEvent,
        title: 'Design review',
        time: {
          kind: 'timed',
          start: new Date(now + 60 * MINUTE).toISOString(),
          end: new Date(now + 90 * MINUTE).toISOString(),
          timeZone: 'UTC',
        },
      },
    ],
    home: [],
  },
  todos: todos
    ? [
        {
          ...todo,
          id: 'todo-due',
          title: 'Water the plants',
          dueAt: new Date(now + 30 * MINUTE).toISOString(),
        },
        { ...todo, id: 'todo-someday', title: 'Sort the garage' },
        ...extra,
      ]
    : extra,
  ...(homeAssistant ? { homeAssistant: { connected: true } } : {}),
});

type Saved = { method: string; path: string; body?: unknown };

const workingChat: Ticket = {
  ...generalTicket,
  key: 'chat-working',
  kind: 'chat',
  summary: 'Tidy the release notes',
  status: 'running',
};

const digestCron = (now: number) => ({
  ...cronFixture,
  id: 'cron-digest',
  name: 'Evening digest',
  runs: [
    {
      at: new Date(now - 30 * MINUTE).toISOString(),
      status: 'started' as const,
      chat: 'chat-digest',
    },
  ],
});

const GLADOS = { url: 'https://glados.example.test', name: 'GLaDOS' };

const linkedNow: LinkedNow = [
  {
    instance: GLADOS,
    items: [
      {
        key: 'TEST-412',
        summary: 'Show saved carts on the account page for signed-in shoppers',
        status: 'approval',
        updatedAt: '2026-01-07T00:00:00.000Z',
      },
      {
        key: 'chat-audit',
        kind: 'chat',
        summary: 'Audit the staging migrations before the release goes out on Friday',
        status: 'waiting',
        remoteWaiting: {
          instance: { url: 'https://wheatley.example.test', name: 'Wheatley' },
          chat: { key: 'chat-cake', summary: 'Carry the cake recipe over' },
          kind: 'question',
        },
        updatedAt: '2026-01-08T00:00:00.000Z',
      },
    ],
  },
];

type Upcoming = NonNullable<Dashboard['upcoming']>;

const GB = 1024 ** 3;

const system = (
  id: string,
  name: string,
  cpu: number,
  extra: Partial<ServerCard> = {},
): ServerCard => ({
  id,
  name,
  status: 'up',
  uptime: 12 * 86_400,
  cpu,
  memoryPercent: 41,
  memory: { used: 6.5 * GB, total: 16 * GB },
  diskPercent: 83,
  disk: { used: 415 * GB, total: 500 * GB },
  network: { recv: 1_400_000, sent: 380_000 },
  temperature: 48,
  containers: 14,
  os: 'Debian 13',
  updatedAt: '2026-01-01T12:00:00.000Z',
  spark: [],
  ...extra,
});

export const SERVERS: ServersOverview = {
  connected: true,
  url: 'https://beszel.example.test',
  readAt: '2026-01-01T12:00:00.000Z',
  range: '1h',
  systems: [system('atlas1', 'Atlas', 12), system('pbody1', 'P-body', 64, { containers: 3 })],
  notices: [],
  containers: Array.from({ length: 8 }, (_, index) => ({
    name:
      ['immich', 'jellyfin', 'home-assistant', 'grafana', 'loki', 'pihole', 'swag', 'arcane'][
        index
      ] ?? 'other',
    system: index % 2 ? 'P-body' : 'Atlas',
    cpu: 40 - index * 4,
    memory: (8 - index) * 200 * 1024 ** 2,
    recv: 1000,
    sent: 1000,
  })),
};

const NO_BESZEL: ServersOverview = { connected: false, range: '1h', systems: [], notices: [] };

const hourAt = (now: number, index: number) =>
  new Date(Math.floor(now / 3_600_000 + index + 1) * 3_600_000).toISOString();

const forecastFixture = (now: number): FrameForecast => ({
  now: {
    temperature: 62.4,
    unit: '°F',
    condition: 'partlycloudy',
    apparent: 60,
    humidity: 54,
    windSpeed: 9,
    windUnit: 'mph',
    uv: 3,
  },
  hourly: Array.from({ length: 12 }, (_, index) => ({
    at: hourAt(now, index),
    temperature: 62 - index,
    condition: index < 4 ? 'partlycloudy' : 'rainy',
    precipitation: index * 8,
  })),
  daily: Array.from({ length: 7 }, (_, index) => ({
    date: new Date(now + index * 86_400_000).toISOString().slice(0, 10),
    high: 64 + index,
    low: 48 + index,
    condition: index % 3 ? 'sunny' : 'cloudy',
    precipitation: index * 10,
  })),
});

export const THREE_CARDS: HomeCard[] = [
  { id: 'needs', kind: 'needs' },
  { id: 'today', kind: 'today' },
  { id: 'todos', kind: 'todos' },
];

export const homeBackend = ({
  homeAssistant = false,
  weather = true,
  todos = true,
  held,
  linkedHeld,
  extra = [],
  quiet = false,
  linked = false,
  reading = false,
  cards = THREE_CARDS,
  working = false,
  digest = false,
  off,
  servers = NO_BESZEL,
  wordy = false,
}: {
  homeAssistant?: boolean;
  weather?: boolean;
  todos?: boolean;
  held?: Promise<void>;
  linkedHeld?: Promise<void>;
  extra?: Todo[];
  quiet?: boolean;
  linked?: boolean;
  reading?: boolean;
  cards?: HomeCard[];
  working?: boolean;
  digest?: boolean;
  off?: ViewId[];
  servers?: ServersOverview;
  wordy?: boolean;
} = {}) => {
  const seeded = seed(Date.now(), homeAssistant, todos && !quiet, extra);

  const upcoming: Upcoming = {
    ...seeded.upcoming,
    events: quiet ? [] : (seeded.upcoming?.events ?? []),
    home: [],
    ...(reading ? { reading: true } : {}),
  };

  let current: Dashboard = {
    ...seeded,
    ...(wordy ? { tickets: seeded.tickets.map(wordier) } : {}),
    ...(quiet ? { tickets: [] } : {}),
    ...(working ? { chats: [...(seeded.chats ?? []), workingChat] } : {}),
    ...(digest
      ? {
          crons: [...(seeded.crons ?? []), digestCron(Date.now())],
          chats: [
            ...(seeded.chats ?? []),
            { ...generalTicket, key: 'chat-digest', kind: 'chat', status: 'completed' },
          ],
        }
      : {}),
    home: { cards },
    ...(off ? { sidebar: { off } } : {}),
    upcoming,
  };
  const requests: Saved[] = [];

  const replaceTodos = (todos: Todo[]) => {
    current = { ...current, todos };
  };

  const finishReading = () => {
    current = {
      ...current,
      upcoming: { ...upcoming, events: seeded.upcoming?.events ?? [], reading: undefined },
    };
  };

  const handleRequest = async (request: Request) => {
    const path = new URL(request.url).pathname;
    const body = request.method === 'POST' ? await request.json() : undefined;

    requests.push({ method: request.method, path, body });

    if (path === '/api/dashboard') {
      await held;

      return Response.json(current);
    }

    if (path === '/api/link/now' && (linked || linkedHeld)) {
      await linkedHeld;

      return Response.json(linked ? linkedNow : []);
    }

    if (linked && path === '/api/instances/status') return Response.json({ online: false });

    if (path === '/api/needs/dismissals') {
      const { add = [], remove = [] } = body as { add?: { key: string }[]; remove?: string[] };
      const at = new Date().toISOString();

      current = {
        ...current,
        needDismissals: [
          ...add.map((item) => ({ ...item, at }) as NeedDismissal),
          ...(current.needDismissals ?? []).filter((item) => !remove.includes(item.key)),
        ],
      };

      return Response.json(current.needDismissals);
    }

    if (path === '/api/home-assistant/weather') {
      return Response.json({
        weather: weather ? { temperature: 62.4, unit: '°F', condition: 'partlycloudy' } : null,
      });
    }

    if (path === '/api/home-assistant/forecast') {
      return Response.json({ forecast: weather ? forecastFixture(Date.now()) : null });
    }

    if (path === '/api/servers') return Response.json(servers);

    if (path === '/api/todos') {
      const created = { ...todo, ...TodoInputSchema.parse(body), id: 'todo-new' };

      replaceTodos([...(current.todos ?? []), created]);

      return Response.json(created, { status: 201 });
    }

    if (path.endsWith('/complete')) {
      const found = current.todos?.find((item) => path.includes(item.id));

      if (!found) return Response.json({ error: 'Unknown todo' }, { status: 404 });

      const done = {
        ...found,
        revision: found.revision + 1,
        completedAt: new Date().toISOString(),
      };

      replaceTodos((current.todos ?? []).map((item) => (item.id === found.id ? done : item)));

      return Response.json(done);
    }

    const needs = await answerNeeds(request, async () => {
      await linkedHeld;

      return { dashboard: current, linked: linked ? linkedNow : [] };
    });

    if (needs) return needs;

    return path.startsWith('/api/')
      ? Response.json({ error: 'No live APIs in this fixture' }, { status: 503 })
      : undefined;
  };

  return { handleRequest, requests, current: () => current, finishReading };
};

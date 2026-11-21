import { realpathSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { openNodeSqliteStorage } from '@earendil-works/pi-durable/storage/sqlite/node';
import { PROFILE_DATABASE } from '@visor/shared/desktop-runtime';
import { guardIsolation } from '@visor/testing/isolation';

import { type Config, resolveDatabase } from '@/server/runtime/config';
import { defaultSettings } from '@/server/settings/settings';
import {
  type CountedApplication,
  openCountedApplication,
  seedChats,
  seedTurns,
} from '@/server/work-count.fixture';

import { ENDPOINT_TIMINGS_LINE } from './endpoints';
import { percentile } from './metrics';

// The bench starts this in a throwaway home under the system's temporary folder. Started any other
// way it stops before it opens anything, and like a test it refuses real CLIs and anything past
// loopback.
if (!realpathSync(process.env.HOME ?? '/').startsWith(realpathSync(tmpdir())))
  throw new Error('The endpoint backend runs only in the throwaway home the bench gives it.');

guardIsolation();

const CHATS = 300;
const ARCHIVED = 270;
const TURNS = 300;
const TODOS = 300;
const ROUNDS = 3;
const SAMPLES = 20;
const WARMUPS = 3;

type Todo = { id: string; revision: number };

type Endpoint = {
  name: string;
  /** What the request needs first, outside its timing, like a change for it to find. */
  before?: () => Promise<unknown>;
  run: () => Promise<{ status: number; text: string }>;
  /** Lets what the request started finish, outside its timing. */
  after?: () => Promise<unknown>;
};

const json = <T>(text: string): T => JSON.parse(text);

// The clock moves past every window a read may reuse an earlier one in.
const agingClock = () => {
  const now = Date.now;
  let ahead = 0;

  Date.now = () => now() + ahead;

  return () => {
    ahead += 60_000;
  };
};

const seed = async (counted: CountedApplication) => {
  const keys = await seedChats(counted, CHATS);
  const [long, open] = keys;

  await seedTurns(counted, long, TURNS);

  for (const key of keys.slice(-ARCHIVED))
    await counted.request('POST', '/api/conversations/archive', { key, archived: true });

  const todos: Todo[] = [];

  for (let index = 0; index < TODOS; index += 1)
    todos.push(
      json(
        (
          await counted.request('POST', '/api/todos', {
            title: `Todo ${index}`,
            notes: 'Check the pricing card on a phone.',
          })
        ).text,
      ),
    );

  return { long, open, todo: todos[0] };
};

let highlights = 0;

// A thousand lines of TypeScript, new each time so the server colors it rather than reusing it.
const chamberFile = () => ({
  path: 'src/chamber.ts',
  text: `// Sample ${(highlights += 1)}\n${"export const chamber = async (subject: string) => ['Test', subject].join(' ');\n".repeat(1000)}`,
});

// Nothing running, as the dashboard reads it, so a message's reply is over before the next sample.
const idle = async ({ app }: CountedApplication) => {
  for (;;) {
    const { tickets, chats = [] } = await app.dashboard();

    if (![...tickets, ...chats].some((item) => item.status === 'running')) return;

    await Bun.sleep(2);
  }
};

const endpoints = (
  counted: CountedApplication,
  { long, open, todo }: Awaited<ReturnType<typeof seed>>,
  age: () => void,
): Endpoint[] => {
  const { request } = counted;
  const get = (path: string) => () => request('GET', path);
  const post = (path: string, body: () => unknown) => () => request('POST', path, body());
  let flip = false;
  const toggle = () => (flip = !flip);
  const rename = post(`/api/tickets/${open}/title`, () => ({ title: `Chamber ${toggle()}` }));
  const stored = { ...todo };

  // Checked off, then put back, so each sample finds a todo to change.
  const checkOff = async () => {
    const answered = await request(
      'POST',
      `/api/todos/${stored.id}/${toggle() ? 'complete' : 'reopen'}`,
      { revision: stored.revision },
    );

    if (answered.status < 300) stored.revision = json<Todo>(answered.text).revision;

    return answered;
  };

  return [
    { name: 'dashboard', run: get('/api/dashboard') },
    { name: 'dashboard after a change', before: rename, run: get('/api/dashboard') },
    { name: 'dashboard full reread', before: async () => age(), run: get('/api/dashboard') },
    { name: 'archived page (50 rows)', run: get('/api/conversations/archived') },
    { name: 'conversation open (300 turns)', run: get(`/api/tickets/${long}`) },
    {
      name: 'conversation open after a commit (300 turns)',
      before: post(`/api/tickets/${long}/todos`, () => ({ subject: 'Check the board' })),
      run: get(`/api/tickets/${long}`),
    },
    {
      name: 'conversation settings (300 turns)',
      run: post(`/api/tickets/${long}/settings`, () => ({
        provider: 'fixture',
        modelId: 'fixture',
        thinkingLevel: toggle() ? 'low' : 'medium',
      })),
    },
    {
      name: 'send message (300 turns)',
      run: post(`/api/tickets/${long}/messages`, () => ({
        content: 'What about the last chamber?',
        requestId: crypto.randomUUID(),
      })),
      after: () => idle(counted),
    },
    { name: 'rename chat', run: rename },
    {
      name: 'pin',
      run: post('/api/pins', () => ({ pin: { kind: 'item', key: open }, pinned: toggle() })),
    },
    {
      name: 'archive',
      run: post('/api/conversations/archive', () => ({ key: open, archived: toggle() })),
    },
    {
      name: 'snooze',
      run: post('/api/conversations/snooze', () =>
        toggle()
          ? { key: open, until: new Date(Date.now() + 3_600_000).toISOString() }
          : { key: open, seconds: null },
      ),
    },
    {
      name: 'clear notice',
      run: post('/api/notifications/clear', () => ({ ids: [`done:${open}`] })),
    },
    { name: 'todo check off', run: checkOff },
    { name: 'todo list (300)', run: get('/api/todos') },
    { name: 'code folders', run: get('/api/code/folders') },
    { name: 'code highlight (1,000 lines)', run: post('/api/code/highlight', chamberFile) },
    { name: 'model list', run: get('/api/models/available') },
    // Each sample finds the last check too old, so it checks again: the away one never answers.
    { name: 'instances (one away)', before: async () => age(), run: get('/api/instances/status') },
    { name: 'settings', run: get('/api/settings') },
  ];
};

const sample = async ({ name, before, run, after }: Endpoint) => {
  await before?.();

  const started = performance.now();
  const { status, text } = await run();
  const elapsed = performance.now() - started;

  if (status >= 300) throw new Error(`${name} answered ${status}: ${text.slice(0, 300)}`);

  await after?.();

  return elapsed;
};

// Each request in rounds, pooled, so a stall on the machine during one round doesn't decide it.
const time = async (all: Endpoint[]) => {
  const samples = new Map<string, number[]>(all.map(({ name }) => [name, []]));

  for (let round = 0; round < ROUNDS; round += 1)
    for (const endpoint of all)
      for (let attempt = 0; attempt < WARMUPS + SAMPLES; attempt += 1) {
        const elapsed = await sample(endpoint);

        if (attempt >= WARMUPS) samples.get(endpoint.name)?.push(elapsed);
      }

  return all.map(({ name }) => ({ name, ms: percentile(samples.get(name) ?? [], 0.5) }));
};

const folder = await mkdtemp(join(tmpdir(), 'visor-bench-endpoints-profile-'));

// Another instance that's away: it takes the connection and never answers, as one past a dropped
// network does until the check gives up on it.
const away = Bun.listen({ hostname: '127.0.0.1', port: 0, socket: { data: () => {} } });

const config: Config = {
  ...defaultSettings(),
  instances: [{ name: 'Away', url: `http://127.0.0.1:${away.port}` }],
  skillsRoot: join(folder, 'skills'),
  agentsRoot: join(folder, 'agents'),
  database: resolveDatabase(join(folder, 'profile', PROFILE_DATABASE)),
};

// The profile's own kind of storage, so a read costs what it does in the app.
const counted = await openCountedApplication({
  config,
  storage: await openNodeSqliteStorage(join(folder, 'durable.sqlite')),
});

try {
  const seeded = await seed(counted);
  const timings = await time(endpoints(counted, seeded, agingClock()));

  console.log(`${ENDPOINT_TIMINGS_LINE}${JSON.stringify(timings)}`);
} finally {
  await counted.close();
  away.stop(true);
  await rm(folder, { recursive: true, force: true });
}

// Timers the application left behind don't hold the bench.
process.exit(0);

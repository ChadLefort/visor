import { realpathSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { BACKGROUND_CONTEXT } from '@earendil-works/chord/context';
import { LiveDoc } from '@earendil-works/pi-durable';
import { openNodeSqliteStorage } from '@earendil-works/pi-durable/storage/sqlite/node';
import { timingsLine } from '@visor/shared/build/bench-timings';
import { PROFILE_DATABASE } from '@visor/shared/build/desktop-runtime';
import { guardIsolation } from '@visor/testing/isolation/isolation';
import * as z from 'zod/mini';

import { DEMO_REPO } from '~/demo/github';
import { LARGE_PULL } from '~/demo/large-pulls/large-pulls';
import { createDemoGh } from '~/demo/pulls/gh';
import type { GhCommand } from '~/server/github/commands';
import { resolveDatabase } from '~/server/runtime/config';
import type { Config } from '~/server/runtime/config';
import { defaultSettings } from '~/server/settings/settings';
import {
  openCountedApplication,
  seedChats,
  seedToolCalls,
  seedTurns,
} from '~/server/work-count.fixture';
import type { CountedApplication } from '~/server/work-count.fixture';

import { percentile } from './metrics';

if (!realpathSync(process.env.HOME ?? '/').startsWith(realpathSync(tmpdir()))) {
  throw new Error('The endpoint backend runs only in the throwaway home the bench gives it.');
}

guardIsolation();

const CHATS = 300;
const ARCHIVED = 270;
const TURNS = 300;
const RUN_CALLS = 100;
const RUN_OUTPUT = 'chamber open\n'.repeat(1000);
const LONG_RUN_CALLS = 3000;
const REPLY_TOKENS = 1000;
const PICTURE_BYTES = 500_000;
const TODOS = 300;
const ROUNDS = 3;
const SAMPLES = 20;
const WARMUPS = 3;

const TodoSchema = z.object({ id: z.string(), revision: z.number() });

type Todo = z.infer<typeof TodoSchema>;

type Endpoint = {
  name: string;
  before?: () => Promise<unknown>;
  run: () => Promise<{ status: number; text: string }>;
  after?: () => Promise<unknown>;
};

// The clock moves past every window a read may reuse an earlier one in.
const agingClock = () => {
  const now = Date.now;
  let ahead = 0;

  Date.now = () => now() + ahead;

  return () => {
    ahead += 60_000;
  };
};

const PNG_HEADER = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJ';

const picture = () =>
  Buffer.concat([Buffer.from(PNG_HEADER, 'base64'), Buffer.alloc(PICTURE_BYTES)]).toString(
    'base64',
  );

const seed = async (counted: CountedApplication) => {
  const keys = await seedChats(counted, CHATS);
  const [long, open, pictures, run] = keys;

  await seedTurns(counted, long, TURNS);

  await seedToolCalls(counted, pictures, 70, { text: RUN_OUTPUT, tokens: REPLY_TOKENS });
  await seedToolCalls(counted, pictures, 30, { image: picture(), tokens: REPLY_TOKENS });
  await seedToolCalls(counted, run, LONG_RUN_CALLS, { text: RUN_OUTPUT, tokens: REPLY_TOKENS });

  for (const key of keys.slice(4, -ARCHIVED)) {
    await seedToolCalls(counted, key, RUN_CALLS, { text: RUN_OUTPUT });
  }

  for (const key of keys.slice(-ARCHIVED)) {
    await counted.request('POST', '/api/conversations/archive', { key, archived: true });
  }

  const todos: Todo[] = [];

  for (let index = 0; index < TODOS; index += 1) {
    todos.push(
      TodoSchema.parse(
        JSON.parse(
          (
            await counted.request('POST', '/api/todos', {
              title: `Todo ${index}`,
              notes: 'Check the pricing card on a phone.',
            })
          ).text,
        ),
      ),
    );
  }

  return { long, open, pictures, run, todo: todos[0] };
};

let highlights = 0;

// A thousand lines of TypeScript, new each time so the server colors it rather than reusing it.
const chamberFile = () => ({
  path: 'src/chamber.ts',
  text: `// Sample ${(highlights += 1)}\n${"export const chamber = async (subject: string) => ['Test', subject].join(' ');\n".repeat(1000)}`,
});

const demoGh = createDemoGh();

// oxlint-disable-next-line visor/comments -- GitHub takes far longer; this only has to show in a reading
const GITHUB_MS = 25;

const largePullGh: GhCommand = async (args, options) => {
  if (!args.includes(String(LARGE_PULL)) && !args.includes(`number=${LARGE_PULL}`)) {
    throw new Error('The endpoint bench reads one pull request.');
  }

  await Bun.sleep(GITHUB_MS);

  return demoGh(args, options);
};

const pullEndpoints = ({ request }: CountedApplication): Endpoint[] => {
  const pull = `/api/github/pulls/${DEMO_REPO}/${LARGE_PULL}`;
  const diff = () => request('GET', `${pull}/diff`);

  return [
    {
      name: 'pull request diff (300 files)',
      before: () => request('GET', `${pull}?fresh=1`),
      run: diff,
    },
    { name: 'pull request diff again (300 files)', run: diff },
  ];
};

const followed = async (counted: CountedApplication, key: string) => {
  const { harness, conversations } = counted.app;
  const id = await conversations.conversationId(key);
  const streams = [0, 1].map(() => conversations.follow(key, id, { imageRefs: true }));

  return {
    before: () => seedToolCalls(counted, key, 1, { tokens: REPLY_TOKENS }),
    run: async () => {
      const live = await harness.snapshot(LiveDoc, id, BACKGROUND_CONTEXT);

      await Promise.all(streams.map(({ read }) => read(live)));

      return { status: 200, text: '' };
    },
  };
};

const PageSchema = z.object({ before: z.string() });

const earlierEndpoints = async (
  { request }: CountedApplication,
  { run }: Awaited<ReturnType<typeof seed>>,
): Promise<Endpoint[]> => {
  const pages: Endpoint[] = [];
  let path = `/api/tickets/${run}`;

  for (let page = 1; page <= 8; page += 1) {
    const { before } = PageSchema.parse(JSON.parse((await request('GET', path)).text));
    const at = `/api/tickets/${run}/earlier?before=${before}`;

    path = at;

    pages.push({
      name: `conversation earlier page ${page} (3,000 calls)`,
      run: () => request('GET', at),
    });
  }

  return pages.filter((_, index) => index === 0 || index === 7);
};

const followEndpoints = async (
  counted: CountedApplication,
  { pictures, run }: Awaited<ReturnType<typeof seed>>,
): Promise<Endpoint[]> => [
  {
    name: 'conversation follow after a step (30 pictures)',
    ...(await followed(counted, pictures)),
  },
  {
    name: 'conversation follow after a step (3,000 calls)',
    ...(await followed(counted, run)),
  },
];

// Nothing running, as the dashboard reads it, so a message's reply is over before the next sample.
const idle = async ({ app }: CountedApplication) => {
  for (;;) {
    const { tickets, chats = [] } = await app.dashboard();

    if (![...tickets, ...chats].some((item) => item.status === 'running')) return;

    await Bun.sleep(2);
  }
};

const requests = ({ request }: CountedApplication) => ({
  get: (path: string) => () => request('GET', path),
  post: (path: string, body: () => unknown) => () => request('POST', path, body()),
});

const conversationEndpoints = (
  counted: CountedApplication,
  long: string,
  toggle: () => boolean,
): Endpoint[] => {
  const { get, post } = requests(counted);

  return [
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
  ];
};

const checkOff = ({ request }: CountedApplication, todo: Todo, toggle: () => boolean) => {
  const stored = { ...todo };

  return async () => {
    const answered = await request(
      'POST',
      `/api/todos/${stored.id}/${toggle() ? 'complete' : 'reopen'}`,
      { revision: stored.revision },
    );

    if (answered.status < 300) {
      stored.revision = TodoSchema.parse(JSON.parse(answered.text)).revision;
    }

    return answered;
  };
};

const endpoints = (
  counted: CountedApplication,
  { long, open, todo }: Awaited<ReturnType<typeof seed>>,
  age: () => void,
): Endpoint[] => {
  const { get, post } = requests(counted);
  let flip = false;
  const toggle = () => (flip = !flip);
  const rename = post(`/api/tickets/${open}/title`, () => ({ title: `Chamber ${toggle()}` }));

  return [
    { name: 'dashboard', run: get('/api/dashboard') },
    { name: 'dashboard after a change', before: rename, run: get('/api/dashboard') },
    { name: 'dashboard full reread', before: async () => age(), run: get('/api/dashboard') },
    { name: 'archived page (50 rows)', run: get('/api/conversations/archived') },
    ...conversationEndpoints(counted, long, toggle),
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
    { name: 'todo check off', run: checkOff(counted, todo, toggle) },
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

  for (let round = 0; round < ROUNDS; round += 1) {
    for (const endpoint of all) {
      for (let attempt = 0; attempt < WARMUPS + SAMPLES; attempt += 1) {
        const elapsed = await sample(endpoint);

        if (attempt >= WARMUPS) samples.get(endpoint.name)?.push(elapsed);
      }
    }
  }

  return all.map(({ name }) => ({ name, ms: percentile(samples.get(name) ?? [], 0.5) }));
};

const directory = await mkdtemp(join(tmpdir(), 'visor-bench-endpoints-profile-'));

// Another instance that's away: it takes the connection and never answers, as one past a dropped
// network does until the check gives up on it.
const away = Bun.listen({ hostname: '127.0.0.1', port: 0, socket: { data: () => {} } });

const config: Config = {
  ...defaultSettings(),
  instances: [{ name: 'Away', url: `http://127.0.0.1:${away.port}` }],
  skillsRoot: join(directory, 'skills'),
  agentsRoot: join(directory, 'agents'),
  database: resolveDatabase(join(directory, 'profile', PROFILE_DATABASE)),
};

// The profile's own kind of storage, so a read costs what it does in the app.
const counted = await openCountedApplication({
  config,
  storage: await openNodeSqliteStorage(join(directory, 'durable.sqlite')),
  integrationCommands: { gh: largePullGh },
});

try {
  const seeded = await seed(counted);

  const timings = await time([
    ...endpoints(counted, seeded, agingClock()),
    ...(await earlierEndpoints(counted, seeded)),
    ...pullEndpoints(counted),
    ...(await followEndpoints(counted, seeded)),
  ]);

  console.log(timingsLine('endpoint', timings));
} finally {
  await counted.close();
  away.stop(true);
  await rm(directory, { recursive: true, force: true });
}

// Timers the application left behind don't hold the bench.
process.exit(0);

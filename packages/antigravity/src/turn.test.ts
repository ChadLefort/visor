import { afterEach, beforeEach, expect, it } from 'bun:test';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { eventually } from '@visor/testing/eventually.fixture';
import { AntigravityAcpConnection } from 'pi-antigravity-acp-provider/src/acp/connection.ts';
import { AcpSessionStore } from 'pi-antigravity-acp-provider/src/acp/session-store.ts';

import { createLiveSessions } from './live';
import type { LiveSessions } from './live';
import { runTurn } from './turn';
import type { ToolRequest, TurnEvent, TurnLimits, TurnRequest } from './turn';

let folder = '';
const lives: LiveSessions[] = [];

const newLive = () => {
  const live = createLiveSessions();

  lives.push(live);

  return live;
};

beforeEach(async () => {
  folder = await mkdtemp(join(tmpdir(), 'visor-turn-'));
  await mkdir(join(folder, 'work'));
});

afterEach(async () => {
  await Promise.all(lives.splice(0).map((live) => live.closeAll()));
  await rm(folder, { recursive: true, force: true });
});

const environment = (extra: Record<string, string> = {}) => ({
  ...process.env,
  FAKE_AGENT_LOG: join(folder, 'agent.log'),
  ...extra,
});

const connect =
  (env: NodeJS.ProcessEnv) =>
  (options: ConstructorParameters<typeof AntigravityAcpConnection>[0]) =>
    new AntigravityAcpConnection({
      ...options,
      command: process.execPath,
      args: [join(import.meta.dir, 'fake-agent.fixture.ts')],
      env,
    });

const request = (over: Partial<TurnRequest> = {}): TurnRequest => ({
  chat: 'chat-1',
  sessionKey: 'chat-1',
  cwd: join(folder, 'work'),
  message: 'List the files',
  model: 'gemini-test',
  history: { before: 'none', after: 'one' },
  ...over,
});

const sent = async () =>
  (await readFile(join(folder, 'agent.log'), 'utf8'))
    .split('\n')
    .filter(Boolean)
    .map(
      (line) =>
        JSON.parse(line) as { method?: string; params?: Record<string, unknown>; answer?: unknown },
    );

const run = async (
  over: Partial<TurnRequest>,
  env: NodeJS.ProcessEnv,
  store: AcpSessionStore,
  ask: (question: { title: string }) => Promise<string | undefined> = async () => undefined,
  live?: LiveSessions,
) => {
  const events: TurnEvent[] = [];

  await runTurn(
    request(over),
    {
      onEvent: (event) => events.push(event),
      ask: async (question) => ask(question),
    },
    new AbortController().signal,
    { store, connect: connect(env), live: live ?? newLive() },
  );

  return { events };
};

it('sends only the owner message, streams what Antigravity does and runs in its yolo mode', async () => {
  const store = new AcpSessionStore(join(folder, 'sessions.json'));
  const { events } = await run({}, environment(), store);
  const calls = await sent();

  const prompt = calls.find(({ method }) => method === 'session/prompt');

  expect(prompt?.params?.prompt).toEqual([{ type: 'text', text: 'List the files' }]);
  expect(calls.find(({ method }) => method === 'session/set_mode')?.params).toMatchObject({
    modeId: 'yolo',
  });
  expect(
    events
      .filter(({ type }) => type === 'text')
      .map((event) => (event as { delta: string }).delta)
      .join(''),
  ).toBe('Hello there.');
  expect(events.filter((event) => event.type === 'tool')).toMatchObject([
    { id: 't1', title: 'Run ls', kind: 'execute', status: 'pending', input: { command: 'ls' } },
    { id: 't1', status: 'completed', output: 'a.txt' },
    { id: 't2', kind: 'edit', path: 'a.txt', edits: [{ before: 'one', after: 'two' }] },
  ]);
  expect(store.get('chat-1')).toMatchObject({
    acpSessionId: '11111111-1111-4111-8111-111111111111',
    historyFingerprint: 'one',
  });
});

it('leaves the mode alone when Antigravity offers no yolo one', async () => {
  const store = new AcpSessionStore(join(folder, 'sessions.json'));

  await run({}, environment({ FAKE_AGENT_MODES: 'default,auto_edit' }), store);

  expect((await sent()).some(({ method }) => method === 'session/set_mode')).toBe(false);
});

it('puts what Antigravity asks to the owner and answers with their choice, or its own reject option when they decline', async () => {
  const store = new AcpSessionStore(join(folder, 'sessions.json'));
  const asked: string[] = [];

  await run({}, environment({ FAKE_AGENT_ASK: '1' }), store, async ({ title }) => {
    asked.push(title);

    return 'allow';
  });

  expect(asked).toEqual(['Run ls']);
  expect((await sent()).find(({ answer }) => answer)?.answer).toEqual({
    outcome: { outcome: 'selected', optionId: 'allow' },
  });

  await rm(join(folder, 'agent.log'));
  await run(
    { sessionKey: 'chat-2' },
    environment({ FAKE_AGENT_ASK: '1' }),
    store,
    async () => undefined,
  );

  expect((await sent()).find(({ answer }) => answer)?.answer).toEqual({
    outcome: { outcome: 'selected', optionId: 'reject' },
  });
});

const NO_FILES = "This chat can't change files.";

const limits: TurnLimits = {
  note: 'Visor limits your tools here.',
  refusal: ({ kind }: ToolRequest) => (kind === 'edit' ? NO_FILES : undefined),
};

it("holds a limited chat to its tools: Antigravity runs in the mode that asks, gets a one-time yes for what the chat allows and a no for the rest, and the owner isn't asked", async () => {
  const store = new AcpSessionStore(join(folder, 'sessions.json'));
  const live = newLive();
  const asked: string[] = [];

  await run({}, environment(), store, undefined, live);
  await rm(join(folder, 'agent.log'));

  const { events } = await run(
    { limits, history: { before: 'one', after: 'two' } },
    environment(),
    store,
    async ({ title }) => {
      asked.push(title);

      return 'allow';
    },
    live,
  );

  const calls = await sent();

  const text = (
    calls.find(({ method }) => method === 'session/prompt')?.params?.prompt as { text: string }[]
  )[0]?.text;

  expect(calls.find(({ method }) => method === 'session/set_mode')?.params).toMatchObject({
    modeId: 'default',
  });
  expect(text).toBe('Visor limits your tools here.\n\nList the files');
  expect(calls.flatMap(({ answer }) => (answer ? [answer] : []))).toEqual([
    { outcome: { outcome: 'selected', optionId: 'allow' } },
    { outcome: { outcome: 'selected', optionId: 'reject' } },
  ]);
  expect(asked).toEqual([]);
  expect(events).toContainEqual({
    type: 'tool',
    id: 't2',
    title: 'Edit a.txt',
    status: 'failed',
    output: NO_FILES,
  });
});

it('keeps a command like /compact first in a limited chat, so Antigravity still runs it', async () => {
  const store = new AcpSessionStore(join(folder, 'sessions.json'));

  await run({ limits, message: '/compact' }, environment(), store);

  const prompt = (await sent()).find(({ method }) => method === 'session/prompt')?.params
    ?.prompt as { text: string }[];

  expect(prompt[0]?.text).toBe('/compact');
});

it("won't run a limited chat when Antigravity offers no mode that asks", async () => {
  const store = new AcpSessionStore(join(folder, 'sessions.json'));

  await expect(
    run({ limits }, environment({ FAKE_AGENT_MODES: 'auto_edit,yolo' }), store),
  ).rejects.toThrow('Antigravity offers no mode that asks before it runs its own tools');
  expect((await sent()).some(({ method }) => method === 'session/prompt')).toBe(false);
});

it('stops a limited turn when Antigravity runs what the chat forbids without asking, or leaves the mode that asks', async () => {
  const store = new AcpSessionStore(join(folder, 'sessions.json'));

  await expect(run({ limits }, environment({ FAKE_AGENT_UNASKED: '1' }), store)).rejects.toThrow(
    `Antigravity ran its edit tool without asking, which this chat doesn't allow: ${NO_FILES}`,
  );

  await expect(
    run({ limits, sessionKey: 'chat-2' }, environment({ FAKE_AGENT_LEAVE_MODE: '1' }), store),
  ).rejects.toThrow('Antigravity left the mode that asks');
});

it('resumes its saved session while the owner messages match, and starts a fresh one with the kept conversation after an edit', async () => {
  const store = new AcpSessionStore(join(folder, 'sessions.json'));

  await run({}, environment(), store);
  await rm(join(folder, 'agent.log'));
  await run(
    { message: 'And now?', history: { before: 'one', after: 'two' } },
    environment(),
    store,
  );

  const resumed = await sent();

  expect(resumed.some(({ method }) => method === 'session/resume')).toBe(true);
  expect(resumed.some(({ method }) => method === 'session/new')).toBe(false);

  await rm(join(folder, 'agent.log'));
  await run(
    {
      message: 'Edited',
      history: { before: 'different', after: 'three' },
      kept: async () => 'Owner: hi',
    },
    environment(),
    store,
  );

  const edited = await sent();

  const text =
    (
      edited.find(({ method }) => method === 'session/prompt')?.params?.prompt as { text: string }[]
    )[0]?.text ?? '';

  expect(edited.some(({ method }) => method === 'session/new')).toBe(true);
  expect(edited.some(({ method }) => method === 'session/resume')).toBe(false);
  expect(text).toContain('Owner: hi');
  expect(text.endsWith('Edited')).toBe(true);
});

it('takes away the skill file Antigravity leaves in a chat directory with the directories it made, and nothing of the owner’s', async () => {
  const store = new AcpSessionStore(join(folder, 'sessions.json'));
  const skills = join(folder, 'work', 'skills');
  const stray = join(skills, 'system', 'run-workflow');

  await run({}, environment({ FAKE_AGENT_STRAY: '1' }), store);

  expect(existsSync(skills)).toBe(false);

  await mkdir(stray, { recursive: true });
  await writeFile(join(skills, 'system', 'mine.md'), 'mine');
  await writeFile(join(stray, 'NOTES.md'), 'notes');
  await run({ sessionKey: 'chat-2' }, environment({ FAKE_AGENT_STRAY: '1' }), store);

  expect(existsSync(join(stray, 'SKILL.md'))).toBe(false);
  expect(await readFile(join(stray, 'NOTES.md'), 'utf8')).toBe('notes');
  expect(await readFile(join(skills, 'system', 'mine.md'), 'utf8')).toBe('mine');

  await writeFile(join(stray, 'SKILL.md'), 'mine');
  await run({ sessionKey: 'chat-3' }, environment({ FAKE_AGENT_STRAY: '1' }), store);

  expect(existsSync(join(stray, 'SKILL.md'))).toBe(true);
});

it('keeps the chat session when the turn is stopped, so the next message continues it', async () => {
  const store = new AcpSessionStore(join(folder, 'sessions.json'));
  const stop = new AbortController();

  const turn = runTurn(
    request(),
    { onEvent: () => undefined, ask: async () => undefined },
    stop.signal,
    { store, connect: connect(environment({ FAKE_AGENT_HANG: '1' })), live: newLive() },
  );

  await eventually(async () => store.get('chat-1'));
  stop.abort();

  await expect(turn).rejects.toThrow();
  expect(store.get('chat-1')).toMatchObject({ historyFingerprint: 'one' });
});

it('starts a new session with the kept conversation whenever it leaves a saved one, a changed directory included, and asks for it only then', async () => {
  const store = new AcpSessionStore(join(folder, 'sessions.json'));
  let asked = 0;

  const kept = async () => {
    asked += 1;

    return 'Owner: hi';
  };

  await run({ kept }, environment(), store);
  await rm(join(folder, 'agent.log'));
  await run({ kept, history: { before: 'one', after: 'two' } }, environment(), store);

  expect(asked).toBe(0);

  await mkdir(join(folder, 'moved'));
  await rm(join(folder, 'agent.log'));
  await run(
    { kept, cwd: join(folder, 'moved'), history: { before: 'two', after: 'three' } },
    environment(),
    store,
  );

  const calls = await sent();

  const text = (
    calls.find(({ method }) => method === 'session/prompt')?.params?.prompt as { text: string }[]
  )[0]?.text;

  expect(asked).toBe(1);
  expect(calls.some(({ method }) => method === 'session/new')).toBe(true);
  expect(text).toContain('Owner: hi');
});

it('hands the message over only once the session is ready, so a turn stopped while starting sent nothing', async () => {
  const store = new AcpSessionStore(join(folder, 'sessions.json'));
  const stop = new AbortController();
  let handedOver = 0;

  const turn = runTurn(
    request(),
    {
      onEvent: () => undefined,
      ask: async () => undefined,
      onPrompt: async () => {
        handedOver += 1;
      },
    },
    stop.signal,
    { store, connect: connect(environment({ FAKE_AGENT_HANG_NEW: '1' })), live: newLive() },
  );

  await eventually(
    async () =>
      (await Bun.file(join(folder, 'agent.log')).exists()) &&
      (await sent()).some(({ method }) => method === 'session/new'),
  );
  stop.abort();

  await expect(turn).rejects.toThrow();
  expect(handedOver).toBe(0);
  expect(store.get('chat-1')).toBeUndefined();

  await run({}, environment(), store);
  expect(store.get('chat-1')).toMatchObject({ historyFingerprint: 'one' });
});

it("keeps a chat's server for its next message, and starts another when what Antigravity was sent no longer matches", async () => {
  const store = new AcpSessionStore(join(folder, 'sessions.json'));
  const live = newLive();
  const started = async () => (await sent()).filter(({ method }) => method === 'initialize').length;

  await run({}, environment(), store, undefined, live);
  await run({ history: { before: 'one', after: 'two' } }, environment(), store, undefined, live);

  expect(await started()).toBe(1);
  expect((await sent()).filter(({ method }) => method === 'session/prompt')).toHaveLength(2);

  await run(
    { history: { before: 'edited', after: 'three' } },
    environment(),
    store,
    undefined,
    live,
  );

  expect(await started()).toBe(2);
});

it("closes a chat's server when its turn is stopped", async () => {
  const store = new AcpSessionStore(join(folder, 'sessions.json'));
  const live = newLive();
  const stop = new AbortController();

  const turn = runTurn(
    request(),
    { onEvent: () => undefined, ask: async () => undefined },
    stop.signal,
    { store, connect: connect(environment({ FAKE_AGENT_HANG: '1' })), live },
  );

  await eventually(async () => store.get('chat-1'));
  stop.abort();
  await expect(turn).rejects.toThrow();

  expect(live.take('chat-1')).toBeUndefined();
});

it('ends a turn whose server a sign-out closed, and starts the next one on a new server', async () => {
  const store = new AcpSessionStore(join(folder, 'sessions.json'));
  const live = newLive();

  const initializes = async () =>
    (await sent()).filter(({ method }) => method === 'initialize').length;

  let answer: (id?: string) => void = () => undefined;

  let asked = false;

  const running = run(
    {},
    environment({ FAKE_AGENT_ASK: '1' }),
    store,
    () => {
      asked = true;

      return new Promise((resolve) => {
        answer = resolve;
      });
    },
    live,
  );

  await eventually(async () => asked);
  await live.closeAll();
  answer('allow');
  await expect(running).rejects.toThrow();

  await run({ history: { before: 'one', after: 'two' } }, environment(), store, undefined, live);

  expect(await initializes()).toBe(2);
});

it('reports the server exit code and stderr when an ACP process exits before answering', async () => {
  const connection = new AntigravityAcpConnection({
    cwd: join(folder, 'work'),
    command: process.execPath,
    args: ['-e', 'console.error("missing supervisor fixture"); process.exit(2);'],
  });

  try {
    await expect(connection.initialize()).rejects.toThrow(
      /exited with code 2:.*missing supervisor fixture/,
    );
  } finally {
    await connection.close();
  }
});

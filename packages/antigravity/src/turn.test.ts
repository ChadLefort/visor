import { afterEach, beforeEach, expect, it } from 'bun:test';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { eventually } from '@visor/testing/eventually.fixture';
import { AntigravityAcpConnection } from 'pi-antigravity-acp-provider/src/acp/connection.ts';
import { AcpSessionStore } from 'pi-antigravity-acp-provider/src/acp/session-store.ts';

import { runTurn, type TurnEvent, type TurnRequest } from './turn';

let folder = '';

beforeEach(async () => {
  folder = await mkdtemp(join(tmpdir(), 'visor-turn-'));
  await mkdir(join(folder, 'work'));
});

afterEach(() => rm(folder, { recursive: true, force: true }));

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
) => {
  const events: TurnEvent[] = [];
  const modes: { id: string }[][] = [];

  await runTurn(
    request(over),
    {
      onEvent: (event) => events.push(event),
      ask: async (question) => ask(question),
      onModes: (offered) => modes.push(offered),
    },
    new AbortController().signal,
    { store, connect: connect(env) },
  );

  return { events, modes };
};

it('sends only the owner message, streams what Antigravity does and picks the most permissive mode', async () => {
  const store = new AcpSessionStore(join(folder, 'sessions.json'));
  const { events, modes } = await run({}, environment(), store);
  const calls = await sent();

  const prompt = calls.find(({ method }) => method === 'session/prompt');

  expect(prompt?.params?.prompt).toEqual([{ type: 'text', text: 'List the files' }]);
  expect(calls.find(({ method }) => method === 'session/set_mode')?.params).toMatchObject({
    modeId: 'yolo',
  });
  expect(modes[0]?.map(({ id }) => id)).toEqual(['default', 'auto_edit', 'yolo']);
  expect(
    events
      .filter(({ type }) => type === 'text')
      .map((event) => (event as { delta: string }).delta)
      .join(''),
  ).toBe('Hello there.');
  expect(events.filter((event) => event.type === 'tool')).toMatchObject([
    { id: 't1', title: 'Run ls', kind: 'execute', status: 'pending' },
    { id: 't1', status: 'completed', output: 'a.txt' },
  ]);
  expect(store.get('chat-1')).toMatchObject({
    acpSessionId: '11111111-1111-4111-8111-111111111111',
    historyFingerprint: 'one',
  });
});

it('takes the chat own mode when Antigravity offers it, and the safest of what it offers otherwise', async () => {
  const store = new AcpSessionStore(join(folder, 'sessions.json'));

  await run({ access: 'default' }, environment(), store);

  const first = await sent();

  expect(first.some(({ method }) => method === 'session/set_mode')).toBe(false);

  await rm(join(folder, 'agent.log'));
  await run(
    { sessionKey: 'chat-2' },
    environment({ FAKE_AGENT_MODES: 'default,auto_edit' }),
    store,
  );

  expect((await sent()).find(({ method }) => method === 'session/set_mode')?.params).toMatchObject({
    modeId: 'auto_edit',
  });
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

it('takes away the skills folder Antigravity leaves in a chat folder, and only when it made it', async () => {
  const store = new AcpSessionStore(join(folder, 'sessions.json'));
  const stray = join(folder, 'work', 'skills', 'system', 'run-workflow');

  await run({}, environment({ FAKE_AGENT_STRAY: '1' }), store);

  expect(await Bun.file(join(stray, 'SKILL.md')).exists()).toBe(false);

  await mkdir(stray, { recursive: true });
  await writeFile(join(stray, 'SKILL.md'), 'mine');
  await run({ sessionKey: 'chat-2' }, environment({ FAKE_AGENT_STRAY: '1' }), store);

  expect(await Bun.file(join(stray, 'SKILL.md')).exists()).toBe(true);
});

it('keeps the chat session when the turn is stopped, so the next message continues it', async () => {
  const store = new AcpSessionStore(join(folder, 'sessions.json'));
  const stop = new AbortController();

  const turn = runTurn(
    request(),
    { onEvent: () => undefined, ask: async () => undefined },
    stop.signal,
    { store, connect: connect(environment({ FAKE_AGENT_HANG: '1' })) },
  );

  await eventually(async () => store.get('chat-1'));
  stop.abort();

  await expect(turn).rejects.toThrow();
  expect(store.get('chat-1')).toMatchObject({ historyFingerprint: 'one' });
});

it('starts a new session with the kept conversation whenever it leaves a saved one, a changed folder included, and asks for it only then', async () => {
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

it("signs in with the owner's Gemini API key when they have one, and not otherwise", async () => {
  const store = new AcpSessionStore(join(folder, 'sessions.json'));

  await run({ apiKey: 'AIzaKey' }, environment(), store);

  expect((await sent()).find(({ method }) => method === 'authenticate')?.params).toEqual({
    methodId: 'api-key',
    _meta: { 'api-key': 'AIzaKey' },
  });

  await rm(join(folder, 'agent.log'));
  await run({ sessionKey: 'chat-2' }, environment(), store);

  expect((await sent()).some(({ method }) => method === 'authenticate')).toBe(false);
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
    { store, connect: connect(environment({ FAKE_AGENT_HANG_NEW: '1' })) },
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

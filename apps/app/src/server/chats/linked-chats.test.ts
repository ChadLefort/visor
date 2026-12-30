import { afterEach, expect, mock, spyOn, test } from 'bun:test';
import { mkdir, mkdtemp, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { BACKGROUND_CONTEXT } from '@earendil-works/chord/context';
import { createModels } from '@earendil-works/pi-ai/models';
import { fauxAssistantMessage, fauxToolCall } from '@earendil-works/pi-ai/providers/faux';
import {
  AgentDoc,
  configure,
  createRegistry,
  defineExtension,
  Harness,
  MemoryStorage,
} from '@earendil-works/pi-durable';
import type { TaskId } from '@earendil-works/pi-durable';
import { startedChat } from '@visor/shared/chats/chats';
import type { ConversationSnapshot } from '@visor/shared/chats/conversation';
import { needsOwner } from '@visor/shared/chats/ticket';
import type { LinkedWaiting } from '@visor/shared/chats/ticket';
import { emptyDashboard } from '@visor/shared/home/dashboard.fixture';
import {
  LINK_CHAT_PATH,
  LINK_CHATS_PATH,
  LINK_INSTANCE_HEADER,
  LINK_NOW_PATH,
  LINK_REPORT_PATH,
  LinkedReportSchema,
} from '@visor/shared/link/link';
import { PUSH_DESKTOP_PATH } from '@visor/shared/notifications/push';
import { RequestError } from '@visor/shared/responses';
import { CHAT_ID } from '@visor/shared/tasks/local-tasks';
import { AGENT_MCP_PATH } from '@visor/shared/tools/agent-mcp';
import { TOOL_NAMES } from '@visor/shared/tools/tool-catalog';
import { toolOutputText } from '@visor/shared/tools/tool-output';
import { eventually } from '@visor/testing/eventually.fixture';
import * as z from 'zod/mini';

import { createApiHandler } from '~/server/api/api';
import { setArchived } from '~/server/archive/archive';
import { createLocalFixture } from '~/server/auth/local.fixture';
import { SHELL_ENTRY } from '~/server/conversation-shell/documents';
import { profilePaths } from '~/server/database/profile-paths';
import { createMemorySecretRows } from '~/server/database/secret-rows';
import { readFrameChat } from '~/server/frame/chat';
import { NOW, ticket } from '~/server/frame/today.fixture';
import { savedLinks, signedPost } from '~/server/link/link-state.fixture';
import { PeerRefusedError } from '~/server/link/peer-call';
import {
  createFixtureModels,
  openFixtureApplication,
  settleChat,
} from '~/server/runtime/application.fixture';
import { loadConfig } from '~/server/runtime/config.fixture';
import { offeredIn, parametersOf } from '~/server/runtime/model-request.fixture';
import { createTaskClock } from '~/server/runtime/task-clock.fixture';
import { createSettingsRepository } from '~/server/settings/repository';

import { createLinkedReportTask } from './linked-chats';
import type { ChatTurn } from './turn';

const cleanups: (() => Promise<void>)[] = [];

afterEach(async () => {
  for (const close of cleanups.splice(0).reverse()) await close();

  mock.restore();
});

const TOWER = 'https://visor-tower.example.test';
const MAC = 'https://pi-mac.example.test';
const STUDIO = 'https://visor-studio.example.test';
const BRIEF = 'Run the migration audit.';

const COUNCIL = `---
bestOfN:
  workers:
    - model: fixture/fixture
  reviewers:
    - model: fixture/fixture
---
Review request: $@`;

const THEN = 'then add a todo for each table';

type Transcript = {
  messages: ({ role: string; content: unknown } & Parameters<typeof offeredIn>[0][number])[];
};

const lastOf = ({ messages }: Transcript) => messages.findLast(({ role }) => role !== 'system');

const said = (message: Transcript['messages'][number] | undefined) => {
  const content = message?.content;

  if (typeof content === 'string') return content;

  return Array.isArray(content)
    ? content
        .flatMap((block: { type?: string; text?: string }) =>
          block.type === 'text' && block.text ? [block.text] : [],
        )
        .join('\n')
    : '';
};

const linkedGroup = () => {
  const links = savedLinks([
    { url: TOWER, name: 'Tower' },
    { url: MAC, name: 'Mac' },
    { url: STUDIO, name: 'Studio' },
  ]);

  const signing = (from: string) => (path: string, body: string) =>
    signedPost(links.signer(from), TOWER, path, body);

  return { saved: links.row(TOWER), signed: signing(MAC), studio: signing(STUDIO) };
};

type Sent = { url: string; headers: Headers; body: unknown };

type ModelRequest = { said: string } & ReturnType<typeof offeredIn>;

const WAKE = /^The chat you handed \S+, ".*" \(\S+\), reports below\. (.+)$/m;

type Hold = { until?: Promise<void> };

const QUESTION = /^Question (\w+)\?$/;

const answerHeld = async (question: string, hold: Hold) => {
  await hold.until;

  return question === 'fails'
    ? fauxAssistantMessage('', { stopReason: 'error', errorMessage: 'Invalid request.' })
    : fauxAssistantMessage(`Answer ${question}.`);
};

const scriptModel = (results: string[], woken: string[], requests: ModelRequest[], hold: Hold) => {
  const { options, faux } = createFixtureModels();

  faux.setResponses(
    Array.from({ length: 30 }, () => (transcript: Transcript) => {
      const first = said(transcript.messages.find((message) => message.role === 'user'));
      const last = lastOf(transcript);

      requests.push({ said: said(last), ...offeredIn(transcript.messages) });

      const handTo = /^Hand it to (\S+)$/m.exec(said(last))?.[1];
      const rerunTo = /^Hand it to (\S+) once$/.exec(said(last))?.[1];
      const checkOn = /^Check on (\S+)$/.exec(said(last))?.[1];
      const wake = WAKE.exec(said(last))?.[1];
      const question = QUESTION.exec(said(last))?.[1];

      if (question) return answerHeld(question, hold);

      if (last?.role === 'toolResult') {
        results.push(said(last));

        return fauxAssistantMessage('Handed off.');
      }

      if (wake) {
        woken.push(wake);

        return transcript.messages.some(
          (message) => message.role === 'user' && said(message).includes(THEN),
        )
          ? fauxAssistantMessage('Added a todo for each of the 3 tables.')
          : fauxAssistantMessage(fauxToolCall(TOOL_NAMES.nothing_to_add, {}), {
              stopReason: 'toolUse',
            });
      }

      if (rerunTo) {
        return fauxAssistantMessage(
          fauxToolCall(
            'hand_off',
            { action: 'chat', prompt: BRIEF, instance: rerunTo },
            { id: 'call-hand-off' },
          ),
          { stopReason: 'toolUse' },
        );
      }

      if (handTo) {
        return fauxAssistantMessage(
          fauxToolCall('hand_off', {
            action: 'chat',
            prompt: BRIEF,
            instance: handTo,
            model: 'fixture/fixture:high',
          }),
          { stopReason: 'toolUse' },
        );
      }

      if (checkOn) {
        return fauxAssistantMessage(
          fauxToolCall('hand_off', { action: 'chat', prompt: 'How is it going?', chat: checkOn }),
          { stopReason: 'toolUse' },
        );
      }

      if (said(last) === 'And the views?') return fauxAssistantMessage('Views are fine.');

      if (said(last) === 'Split it off') {
        return fauxAssistantMessage(
          fauxToolCall('hand_off', { action: 'chat', prompt: 'Look at the logs.' }),
          {
            stopReason: 'toolUse',
          },
        );
      }

      return fauxAssistantMessage(
        first.startsWith(BRIEF) ? 'Audit done: 3 tables need indexes.' : 'Noted.',
      );
    }),
  );

  return options;
};

const fixture = async (answer: (url: string, body: unknown) => unknown, remote?: string) => {
  const sent: Sent[] = [];
  const clock = createTaskClock();
  const results: string[] = [];
  const woken: string[] = [];
  const requests: ModelRequest[] = [];
  const hold: Hold = {};

  const peers = async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = input instanceof Request ? input.url : String(input);

    const body: unknown = JSON.parse(typeof init?.body === 'string' ? init.body : 'null');

    sent.push({ url, headers: new Headers(init?.headers), body });

    const reply = answer(url, body);

    if (reply === undefined) throw new TypeError('Fixture peers are offline.');

    return reply instanceof Response ? reply : Response.json(reply);
  };

  spyOn(globalThis, 'fetch').mockImplementation(
    Object.assign(peers, { preconnect: fetch.preconnect }),
  );

  const local = await createLocalFixture();

  cleanups.push(local.close);

  const { saved, signed, studio } = linkedGroup();
  const settings = await createSettingsRepository(local.store);

  const workspace = remote
    ? await realpath(await mkdtemp(join(tmpdir(), 'pi-linked-project-')))
    : undefined;

  if (workspace) {
    Bun.spawnSync(['git', 'init', '-q'], { cwd: workspace });
    Bun.spawnSync(['git', 'remote', 'add', 'origin', remote ?? ''], { cwd: workspace });
    cleanups.push(() => rm(workspace, { recursive: true, force: true }));

    const current = await settings.read();

    await settings.update({
      revision: current.revision,
      settings: { ...current.settings, jiraProjects: { PROJ: [workspace] } },
    });
  }

  const config = { ...loadConfig({ PUBLIC_ORIGIN: local.origin }), database: local.database };

  const app = await openFixtureApplication({
    config,
    storage: new MemoryStorage(),
    modelOptions: scriptModel(results, woken, requests, hold),
    owner: local.owner,
    settings,
    secrets: createMemorySecretRows({ link: saved }),
    jiraReader: async () => [],
    now: clock.now,
  });

  const stopClock = clock.start(app.harness);

  cleanups.push(async () => {
    stopClock();
    await app.close();
  });

  const api = createApiHandler(app, config, local.auth);

  cleanups.push(api.close);

  const request = (
    path: string,
    body: unknown,
    from: typeof signed | Record<string, string> = signed,
  ) => {
    const text = JSON.stringify(body);

    return api.fetch(
      new Request(`${config.origin}${path}`, {
        method: 'POST',
        headers: {
          host: new URL(config.origin).host,
          'content-type': 'application/json',
          ...(typeof from === 'function' ? from(path, text) : from),
        },
        body: text,
      }),
      '127.0.0.1',
    );
  };

  const owned = async (path: string, body: unknown) =>
    request(path, body, Object.fromEntries((await local.login()).headers));

  return {
    app,
    owner: local.owner,
    request,
    owned,
    hold,
    sent,
    results,
    woken,
    requests,
    studio,
    workspace,
    councils: profilePaths(local.database).councils,
  };
};

test("a linked instance's agent hands work here, and the chat's answer goes back to it", async () => {
  const { app, request, sent, requests } = await fixture((url) =>
    url === `${MAC}${LINK_REPORT_PATH}` ? { reported: true } : undefined,
  );

  const body = {
    prompt: BRIEF,
    model: { provider: 'fixture', modelId: 'fixture', thinkingLevel: 'high' },
    origin: { key: 'chat-origin', summary: 'Plan the release', path: '/chat/chat-origin' },
  };

  expect((await request(LINK_CHAT_PATH, body, {})).status).toBe(401);

  const started = await request(LINK_CHAT_PATH, body);

  expect(started.status).toBe(200);

  const chat = (await started.json()) as { key: string; summary: string };
  const snapshot = await app.conversations.snapshot(chat.key);

  expect(chat.summary).toBe(BRIEF);
  expect(snapshot.ticket.origin).toBe('agent');
  expect(snapshot.agent.thinkingLevel).toBe('high');

  expect(snapshot.messages.find((message) => message.role === 'user')?.text).toBe(BRIEF);

  await eventually(() => sent.some((item) => item.url === `${MAC}${LINK_REPORT_PATH}`), {
    message: 'Timed out waiting for the report to go back.',
  });

  const brief = requests.find(({ said }) => said.startsWith(BRIEF))?.said;

  expect(brief).toStartWith(
    `${BRIEF}\n\nMac handed you this from "Plan the release" (${MAC}/chat/chat-origin).`,
  );
  expect(brief).toContain('Your last answer is shown there to the owner as it is');
  expect(brief).toContain("Don't add a summary of it or a note to that conversation.");
  expect(brief).not.toContain('end with what that conversation needs to know');

  const reports = () => sent.filter((item) => item.url === `${MAC}${LINK_REPORT_PATH}`);

  expect(reports()[0]?.body).toEqual({
    heard: [],
    origin: 'chat-origin',
    chat,
    state: expect.stringMatching(/^waiting:/),
    report: 'Audit done: 3 tables need indexes.',
  });
  expect(reports()[0]?.headers.get(LINK_INSTANCE_HEADER)).toBe(TOWER);

  const id = await app.conversations.conversationId(chat.key);

  await app.harness.commit(
    (tx) =>
      tx.appendEntry(id, {
        kind: SHELL_ENTRY,
        data: {
          command: 'git status',
          shared: false,
          requestId: crypto.randomUUID(),
          output: '',
          truncated: false,
          status: 'done',
          exitCode: 0,
          startedAt: 0,
          durationMs: 0,
        },
      }),
    BACKGROUND_CONTEXT,
  );

  await app.conversations.message(chat.key, 'And the views?', 'followUp', 'request-views');
  await eventually(() => reports().length >= 2, {
    message: 'Timed out waiting for the second report.',
  });

  const sleepsUntil = async () => {
    const task = (await app.harness.inspect(BACKGROUND_CONTEXT)).tasks.find(
      ({ record }) => record.kind === 'durable.linked-report',
    );

    return task?.state.kind === 'sleeping' ? task.state.until : undefined;
  };

  const reported = await eventually(sleepsUntil);

  await eventually(async () => ((await sleepsUntil()) ?? 0) > reported, {
    message: 'Timed out waiting for the watcher to look again.',
  });

  expect(reports().map(({ body }) => (body as { report: string }).report)).toEqual([
    'Audit done: 3 tables need indexes.',
    'Views are fine.',
  ]);
  expect(new Set(reports().map(({ body }) => (body as { state: string }).state)).size).toBe(2);
});

test("a chat handed here starts in this instance's project of the same repository, if it has one", async () => {
  const { app, request, workspace } = await fixture(
    () => undefined,
    'git@github.com:example/site.git',
  );

  if (!workspace) throw new Error('Missing the workspace.');

  await app.projects.addProject({ path: workspace });

  const start = async (repository: string) => {
    const started = await request(LINK_CHAT_PATH, {
      prompt: BRIEF,
      repository,
      origin: { key: 'chat-origin', summary: 'Plan the release', path: '/chat/chat-origin' },
    });

    return (await app.conversations.snapshot(((await started.json()) as { key: string }).key))
      .ticket;
  };

  expect((await start('github.com/example/site')).repository).toBe(workspace);
  expect((await start('github.com/example/other')).repository).toBeUndefined();
});

test("a hand-off names the asking conversation's repository by its remote, not its path", async () => {
  const { app, owner, owned, sent, workspace } = await fixture(
    (url) =>
      url === `${MAC}${LINK_CHAT_PATH}` ? { key: 'chat-remote', summary: BRIEF } : undefined,
    'https://github.com/Example/Site.git',
  );

  if (!workspace) throw new Error('Missing the workspace.');

  await app.projects.addProject({ path: workspace });

  const chat = await app.chats.createChat(
    { content: 'Plan the release', mode: 'folder', folder: workspace },
    owner,
  );

  await owned(`/api/tickets/${chat.key}/messages`, {
    content: '@mac run the migration audit.',
    requestId: 'request-site',
    handOff: { instances: [MAC], prompt: 'run the migration audit.' },
  });

  expect(sent.find((item) => item.url === `${MAC}${LINK_CHAT_PATH}`)?.body).toMatchObject({
    repository: 'github.com/example/site',
  });
});

const afterReports = ({ messages }: Pick<ConversationSnapshot, 'messages'>) =>
  messages
    .slice(messages.findIndex((message) => message.source === 'agent'))
    .filter((message) => message.role === 'assistant' && message.text.trim());

test('a report from a linked instance lands once in the conversation that asked, with no echo', async () => {
  const { app, owner, request, woken } = await fixture(() => undefined);
  const chat = await app.chats.createChat({ content: 'Plan the release', mode: 'folder' }, owner);

  await settleChat(app, chat.key);

  const completion = async () =>
    (await app.dashboard()).chats?.find((item) => item.key === chat.key)?.completion?.id;

  const before = await completion();

  const report = {
    origin: chat.key,
    chat: { key: 'chat-remote', summary: BRIEF },
    state: 'waiting:7',
    report: 'Audit done: 3 tables need indexes.',
  };

  expect((await request(LINK_REPORT_PATH, report)).status).toBe(200);
  expect((await request(LINK_REPORT_PATH, { ...report, later: 'field' })).status).toBe(200);
  expect((await request(LINK_REPORT_PATH, { ...report, origin: 'chat-missing' })).status).toBe(404);

  await eventually(() => woken.length > 0, { message: 'Timed out waiting for the wake.' });
  await settleChat(app, chat.key);

  const snapshot = await app.conversations.snapshot(chat.key);
  const reports = snapshot.messages.filter((message) => message.source === 'agent');

  expect(reports).toHaveLength(1);
  expect(reports[0]).toMatchObject({ agent: 'Mac', instance: MAC });
  expect(reports[0]?.text).toBe(
    `Audit done: 3 tables need indexes.\n\n[Open it on Mac](${MAC}/chat/chat-remote)`,
  );
  expect(woken).toHaveLength(1);
  expect(woken[0]).toContain('No other chat this conversation handed off is still working.');
  expect(woken[0]).toContain("so don't restate, summarize, introduce or link to one");
  expect(woken[0]).toContain(`Otherwise call ${TOOL_NAMES.nothing_to_add} and write nothing.`);
  expect(afterReports(snapshot)).toEqual([]);
  expect(await completion()).not.toBe(before);
});

test("a report to an MCP client's chat is shown there, and wakes no model for it", async () => {
  const { app, request, woken } = await fixture((url) =>
    url === `${MAC}${LINK_CHAT_PATH}` ? { key: 'chat-remote', summary: BRIEF } : undefined,
  );

  const { client, token } = await app.mcpTokens.clients.create({
    name: 'Codex',
    tier: 'automation',
  });

  const identity = await app.mcpTokens.identify(token);
  const origin = `mcp-${client.id}`;

  if (!identity) throw new Error('The token names nobody.');

  const started = await app.agentMcp.fetch(
    new Request(`http://visor${AGENT_MCP_PATH}`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        accept: 'application/json, text/event-stream',
      },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 1,
        method: 'tools/call',
        params: {
          name: TOOL_NAMES.hand_off,
          arguments: { action: 'chat', prompt: BRIEF, instance: 'mac' },
        },
      }),
    }),
    identity,
  );

  expect(await started.text()).toContain('chat-remote');

  const reported = await request(LINK_REPORT_PATH, {
    origin,
    chat: { key: 'chat-remote', summary: BRIEF },
    state: 'waiting:7',
    report: 'Audit done.',
  });

  expect(reported.status).toBe(200);
  await settleChat(app, origin);

  const { messages } = await app.conversations.snapshot(origin);

  expect(messages.filter(({ source }) => source === 'agent')).toMatchObject([{ agent: 'Mac' }]);
  expect(messages.filter(({ role }) => role === 'assistant')).toEqual([]);
  expect(woken).toEqual([]);
});

test('a message to two instances shows each report once, and wakes the agent once, after both', async () => {
  const { app, owner, owned, request, studio, woken } = await fixture((url) => {
    if (url === `${MAC}${LINK_CHAT_PATH}`) return { key: 'chat-mac', summary: BRIEF };

    return url === `${STUDIO}${LINK_CHAT_PATH}`
      ? { key: 'chat-studio', summary: BRIEF }
      : undefined;
  });

  const chat = await app.chats.createChat({ content: 'Plan the release', mode: 'folder' }, owner);

  await settleChat(app, chat.key);
  await owned(`/api/tickets/${chat.key}/messages`, {
    content: '@mac @studio run the migration audit.',
    requestId: 'request-both',
    handOff: { instances: [MAC, STUDIO], prompt: 'run the migration audit.' },
  });
  await settleChat(app, chat.key);

  const report = (key: string, text: string) => ({
    origin: chat.key,
    chat: { key, summary: BRIEF },
    state: 'waiting:1',
    report: text,
  });

  await request(LINK_REPORT_PATH, report('chat-mac', 'Audit done: 3 tables need indexes.'));
  await settleChat(app, chat.key);
  expect(woken).toEqual([]);

  await request(
    LINK_REPORT_PATH,
    report('chat-studio', 'Audit done: 2 tables need indexes.'),
    studio,
  );
  await eventually(() => woken.length > 0, { message: 'Timed out waiting for the wake.' });
  await settleChat(app, chat.key);

  const snapshot = await app.conversations.snapshot(chat.key);

  expect(
    snapshot.messages
      .filter((message) => message.source === 'agent')
      .map(({ agent, instance, text }) => ({ agent, instance, text: text.split('\n\n')[0] })),
  ).toEqual([
    { agent: 'Mac', instance: MAC, text: 'Audit done: 3 tables need indexes.' },
    { agent: 'Studio', instance: STUDIO, text: 'Audit done: 2 tables need indexes.' },
  ]);
  expect(woken).toHaveLength(1);
  expect(woken[0]).toContain('The reports from Mac and Studio are all in.');
  expect(woken[0]).toContain('add something across them, like where they disagree');
  expect(afterReports(snapshot)).toEqual([]);

  const framed = await readFrameChat(
    {
      dashboard: async () => emptyDashboard({ chats: [ticket({ key: chat.key, kind: 'chat' })] }),
      messages: async () => snapshot.messages,
    },
    NOW,
    chat.key,
  );

  const shown = framed?.messages ?? [];

  expect(
    shown
      .slice(shown.findIndex((message) => message.instance))
      .map(({ text, instance }) => ({ name: instance?.name, text })),
  ).toEqual([
    { name: 'Mac', text: 'Audit done: 3 tables need indexes.' },
    { name: 'Studio', text: 'Audit done: 2 tables need indexes.' },
  ]);
});

test('a report on an earlier message is shown, and only the one on the last message wakes the agent', async () => {
  const { app, owner, owned, request, woken } = await fixture((url, body) => {
    if (url !== `${MAC}${LINK_CHAT_PATH}`) return undefined;

    const { continue: carried, prompt } = body as { continue?: string; prompt: string };

    return { key: 'chat-remote', summary: BRIEF, ...(carried ? { message: prompt } : {}) };
  });

  const chat = await app.chats.createChat({ content: 'Plan the release', mode: 'folder' }, owner);

  const send = (requestId: string, handOff: object) =>
    owned(`/api/tickets/${chat.key}/messages`, { content: '@mac go on', requestId, handOff });

  const report = async (text: string, heard?: string[]) => {
    await request(LINK_REPORT_PATH, {
      origin: chat.key,
      chat: { key: 'chat-remote', summary: BRIEF },
      state: `waiting:${text}`,
      report: text,
      ...(heard ? { heard } : {}),
    });
    await settleChat(app, chat.key);
  };

  const more = (prompt: string) => ({
    instances: [],
    chats: [{ url: MAC, key: 'chat-remote' }],
    prompt,
  });

  await settleChat(app, chat.key);
  await send('request-1', { instances: [MAC], prompt: BRIEF });
  await send('request-2', more('second'));
  await send('request-3', more('third'));
  await settleChat(app, chat.key);

  await report('Audit done: first.', []);
  await report('Audit done: second.', ['second']);
  expect(woken).toEqual([]);
  expect(
    (await app.conversations.snapshot(chat.key)).messages.filter(
      ({ source }) => source === 'agent',
    ),
  ).toHaveLength(2);

  await report('Audit done: third.', ['second', 'third']);
  expect(woken).toHaveLength(1);

  await send('request-4', more('fourth'));
  await settleChat(app, chat.key);
  await report('Audit done: from an older Visor.');
  expect(woken).toHaveLength(2);
});

test('a report names the messages from the asking chat that its answer covers', async () => {
  const { app, request, sent } = await fixture((url) =>
    url === `${MAC}${LINK_REPORT_PATH}` ? { reported: true } : undefined,
  );

  const ask = async (body: object) =>
    z.parse(
      z.object({ key: z.string(), message: z.optional(z.string()) }),
      await (await request(LINK_CHAT_PATH, { prompt: BRIEF, origin: ORIGIN, ...body })).json(),
    );

  const reports = () => sent.filter(({ url }) => url === `${MAC}${LINK_REPORT_PATH}`);
  const chat = await ask({ idempotencyKey: 'send-1' });

  await eventually(() => reports().length === 1);
  expect(reports()[0]?.body).toMatchObject({ heard: [] });

  const more = await ask({
    idempotencyKey: 'send-2',
    continue: chat.key,
    prompt: 'And the views?',
  });

  await settleChat(app, chat.key);
  await eventually(() => reports().length === 2);
  expect(reports()[1]?.body).toMatchObject({ heard: [more.message] });
});

const carriedOn = async () => {
  const { app, request, sent, hold } = await fixture((url) =>
    url === `${MAC}${LINK_REPORT_PATH}` ? { reported: true } : undefined,
  );

  const ask = async (body: object) =>
    z.parse(
      z.object({ key: z.string() }),
      await (await request(LINK_CHAT_PATH, { prompt: BRIEF, origin: ORIGIN, ...body })).json(),
    ).key;

  const reports = () =>
    sent.flatMap(({ url, body }) =>
      url === `${MAC}${LINK_REPORT_PATH}` ? [LinkedReportSchema.parse(body)] : [],
    );

  const key = await ask({});

  await eventually(() => reports().length === 1);

  const askAll = async (questions: string[]) => {
    const held = Promise.withResolvers<void>();

    hold.until = held.promise;

    for (const question of questions) {
      await ask({ continue: key, prompt: `Question ${question}?` });
    }

    held.resolve();
  };

  return { app, key, reports, askAll };
};

test('a report carries the answer to each queued message once, in order', async () => {
  const { reports, askAll } = await carriedOn();

  await askAll(['one', 'two', 'three']);
  await eventually(() => reports().length === 2);
  expect(reports()[1]?.report).toBe('Answer one.\n\n---\n\nAnswer two.\n\n---\n\nAnswer three.');

  await askAll(['four']);
  await eventually(() => reports().length === 3);
  expect(reports()[2]?.report).toBe('Answer four.');
});

test('a run that fails with a message queued behind it is reported once', async () => {
  const { app, key, reports, askAll } = await carriedOn();

  await askAll(['fails', 'behind']);
  await eventually(() => reports().length === 2, { message: 'Timed out waiting for the failure.' });
  expect(reports()[1]).toMatchObject({ waiting: 'failure' });
  expect(reports()[1]?.heard).toBeUndefined();

  const { ticket: failed, pending } = await app.conversations.snapshot(key);

  expect(failed).toMatchObject({ status: 'waiting', failure: { message: expect.any(String) } });
  expect(pending.map(({ text }) => text)).toEqual(['Question behind?']);

  await askAll(['after']);
  await eventually(() => reports().length === 3);
  expect(reports()).toHaveLength(3);
});

test('the agent speaks once a report is in when the owner asked it to act on the answer', async () => {
  const { app, owner, owned, request, woken } = await fixture((url) =>
    url === `${MAC}${LINK_CHAT_PATH}` ? { key: 'chat-remote', summary: BRIEF } : undefined,
  );

  const chat = await app.chats.createChat({ content: 'Plan the release', mode: 'folder' }, owner);

  await settleChat(app, chat.key);
  await owned(`/api/tickets/${chat.key}/messages`, {
    content: `@mac run the migration audit, ${THEN}.`,
    requestId: 'request-act',
    handOff: { instances: [MAC], prompt: `run the migration audit, ${THEN}.` },
  });
  await settleChat(app, chat.key);
  await request(LINK_REPORT_PATH, {
    origin: chat.key,
    chat: { key: 'chat-remote', summary: BRIEF },
    state: 'waiting:1',
    report: 'Audit done: 3 tables need indexes.',
  });
  await eventually(() => woken.length > 0, { message: 'Timed out waiting for the wake.' });
  await settleChat(app, chat.key);

  expect(woken).toHaveLength(1);
  expect(afterReports(await app.conversations.snapshot(chat.key)).map(({ text }) => text)).toEqual([
    'Added a todo for each of the 3 tables.',
  ]);
});

test('hand_off hands a chat to a linked instance by name, with the mentioned model', async () => {
  const { app, owner, sent, results } = await fixture((url) =>
    url === `${MAC}${LINK_CHAT_PATH}` ? { key: 'chat-remote', summary: BRIEF } : undefined,
  );

  const chat = await app.chats.createChat({ content: 'Hand it to mac', mode: 'folder' }, owner);

  await settleChat(app, chat.key);

  expect(results[0]).toBe(
    `Started the chat "${BRIEF}" (chat-remote) on Mac: ${MAC}/chat/chat-remote. Its answer comes back here as a report when it finishes.`,
  );

  const asked = sent.find((item) => item.url === `${MAC}${LINK_CHAT_PATH}`);

  expect(asked?.body).toEqual({
    idempotencyKey: expect.stringMatching(/^chat-/),
    prompt: BRIEF,
    model: { provider: 'fixture', modelId: 'fixture', thinkingLevel: 'high' },
    origin: { key: chat.key, summary: 'Hand it to mac', path: `/chat/${chat.key}` },
  });
  expect(asked?.headers.get(LINK_INSTANCE_HEADER)).toBe(TOWER);
  expect(asked?.headers.get('authorization')).toBeNull();

  await app.conversations.message(chat.key, 'Hand it to nowhere', 'followUp', 'request-nowhere');
  await settleChat(app, chat.key);

  expect(results[1]).toContain(
    'No linked instance or VM is called nowhere. You can use: Mac, Studio.',
  );

  await app.conversations.message(chat.key, 'Hand it to mac', 'followUp', 'request-mac');
  await settleChat(app, chat.key);

  expect(sent.findLast((item) => item.url === `${MAC}${LINK_CHAT_PATH}`)?.body).toMatchObject({
    prompt: BRIEF,
    word: { id: 'request-mac' },
  });
});

test('a council mentioned with an instance runs there, and puts up no card here', async () => {
  const { app, owner, owned, councils } = await fixture((url) =>
    url === `${MAC}${LINK_CHAT_PATH}` ? { key: 'chat-remote', summary: BRIEF } : undefined,
  );

  await mkdir(councils, { recursive: true });
  await writeFile(join(councils, 'quick.md'), COUNCIL);

  const there = {
    content: '@mac @council:quick look at the cart',
    handOff: { instances: [MAC], prompt: '@council:quick look at the cart' },
  };

  const { key } = await app.chats.createChat({ ...there, mode: 'folder' }, owner);

  const send = async (message: object, requestId: string) => {
    expect((await owned(`/api/tickets/${key}/messages`, { ...message, requestId })).status).toBe(
      202,
    );

    return (await app.conversations.snapshot(key)).council;
  };

  expect((await app.conversations.snapshot(key)).council).toBeUndefined();
  expect(await send(there, 'request-there')).toBeUndefined();
  expect(await send({ content: '@council:quick look at the cart' }, 'request-here')).toMatchObject({
    proposal: { council: 'quick', request: 'look at the cart' },
  });
});

test('two hand-offs to a linked instance with the same provider call id ask with their own keys', async () => {
  const { app, owner, sent } = await fixture((url) =>
    url === `${MAC}${LINK_CHAT_PATH}` ? { key: 'chat-remote', summary: BRIEF } : undefined,
  );

  const chat = await app.chats.createChat(
    { content: 'Hand it to mac once', mode: 'folder' },
    owner,
  );

  await settleChat(app, chat.key);
  await app.conversations.message(chat.key, 'Hand it to mac once', 'followUp', 'request-again');
  await settleChat(app, chat.key);

  const keys = sent
    .filter((item) => item.url === `${MAC}${LINK_CHAT_PATH}`)
    .map(({ body }) => (body as { idempotencyKey?: string }).idempotencyKey);

  expect(keys).toHaveLength(2);
  expect(keys[0]).toMatch(/^chat-/);
  expect(keys[1]).not.toBe(keys[0]);
});

const offersNothingToAdd = (request: ModelRequest | undefined) =>
  request?.tools.has(TOOL_NAMES.nothing_to_add);

const wakeRequest = (requests: readonly ModelRequest[]) =>
  requests.find((item) => WAKE.test(item.said));

const remoteReport = (origin: string) => ({
  origin,
  chat: { key: 'chat-remote', summary: BRIEF },
  state: 'waiting:1',
  report: 'Audit done: 3 tables need indexes.',
});

test('nothing_to_add is offered from the first hand-off on, and the report that wakes the agent has it', async () => {
  const { app, owner, request, requests, woken } = await fixture((url) =>
    url === `${MAC}${LINK_CHAT_PATH}` ? { key: 'chat-remote', summary: BRIEF } : undefined,
  );

  const chat = await app.chats.createChat({ content: 'Plan the release', mode: 'folder' }, owner);

  await settleChat(app, chat.key);
  expect(requests.length).toBeGreaterThan(0);
  expect(requests.some(offersNothingToAdd)).toBe(false);
  expect(requests.every((item) => item.tools.has(TOOL_NAMES.hand_off))).toBe(true);

  const before = requests.length;

  await app.conversations.message(chat.key, 'Hand it to mac', 'followUp', 'request-hand');
  await settleChat(app, chat.key);
  await app.conversations.message(chat.key, 'And the views?', 'followUp', 'request-views');
  await settleChat(app, chat.key);

  const after = requests.slice(before);

  expect(after.map(({ said }) => said)).toEqual([
    'Hand it to mac',
    expect.stringMatching(/^Started the chat/),
    'And the views?',
  ]);
  expect(after.map(offersNothingToAdd)).toEqual([false, true, true]);

  await request(LINK_REPORT_PATH, remoteReport(chat.key));
  await eventually(() => woken.length > 0, { message: 'Timed out waiting for the wake.' });
  await settleChat(app, chat.key);

  expect(offersNothingToAdd(wakeRequest(requests))).toBe(true);
});

test('a conversation handed off before nothing_to_add was held back gets it as the report lands', async () => {
  const { app, owner, request, requests, woken } = await fixture((url) =>
    url === `${MAC}${LINK_CHAT_PATH}` ? { key: 'chat-remote', summary: BRIEF } : undefined,
  );

  const chat = await app.chats.createChat({ content: 'Hand it to mac', mode: 'folder' }, owner);

  await settleChat(app, chat.key);

  const id = await app.conversations.conversationId(chat.key);

  await app.harness.commit((tx) => configure(tx, id, { modelTools: null }), BACKGROUND_CONTEXT);
  expect(
    (await app.harness.snapshot(AgentDoc, id, BACKGROUND_CONTEXT))?.modelTools,
  ).toBeUndefined();

  await request(LINK_REPORT_PATH, remoteReport(chat.key));
  await eventually(() => woken.length > 0, { message: 'Timed out waiting for the wake.' });
  await settleChat(app, chat.key);

  expect(offersNothingToAdd(wakeRequest(requests))).toBe(true);
  expect(afterReports(await app.conversations.snapshot(chat.key))).toEqual([]);
});

const HAND_OFF_PARAMETERS = new Set(['instance', 'chat']);

const aboutInstances = ({ tools, prompt }: ModelRequest) => {
  const startChat = tools.get(TOOL_NAMES.hand_off);

  return {
    parameters: parametersOf(startChat).filter((name) => HAND_OFF_PARAMETERS.has(name)),
    described: /instance/i.test(startChat?.description ?? ''),
    listed: /instance/i.test(prompt),
  };
};

const LINKED = { parameters: ['instance', 'chat'], described: true, listed: true };
const UNLINKED = { parameters: [], described: false, listed: false };

test('a linked instance offers the hand-off with no mention, and still starts chats here', async () => {
  const { app, owner, requests, results } = await fixture(() => undefined);

  const chat = await app.chats.createChat({ content: 'Split it off', mode: 'folder' }, owner);

  await settleChat(app, chat.key);

  const [first] = requests;

  if (!first) throw new Error('The chat made no request.');

  expect(aboutInstances(first)).toEqual(LINKED);
  expect(first.prompt).toContain("Linked Visor instances, for hand_off's and run's instance");
  expect(results[0]).toStartWith('Started the chat');
  expect(results[0]).not.toContain('on Mac');
});

test("a cron's chat hands work to a linked instance it names in words", async () => {
  const { app, sent } = await fixture((url) =>
    url === `${MAC}${LINK_CHAT_PATH}` ? { key: 'chat-remote', summary: BRIEF } : undefined,
  );

  const cron = await app.crons.createCron({
    name: 'Nightly audit',
    prompt: 'Hand it to mac',
    schedule: { kind: 'weekly', days: [0], times: ['03:00'] },
    timeZone: 'UTC',
    enabled: true,
  });

  const [run] = (await app.crons.runCron(cron.id)).runs;

  if (!run?.chat) throw new Error('The cron started no chat.');

  await settleChat(app, run.chat);

  expect(sent.find((item) => item.url === `${MAC}${LINK_CHAT_PATH}`)?.body).toMatchObject({
    prompt: BRIEF,
    origin: { key: run.chat },
  });
});

test('unlinking takes the hand-off away once, refuses one asked for anyway, and old calls still draw', async () => {
  const { app, owner, requests, results } = await fixture((url) =>
    url === `${MAC}${LINK_CHAT_PATH}` ? { key: 'chat-remote', summary: BRIEF } : undefined,
  );

  const chat = await app.chats.createChat({ content: 'Hand it to mac', mode: 'folder' }, owner);

  await settleChat(app, chat.key);
  expect(results[0]).toContain('on Mac');

  await app.link.remove({ url: MAC });
  await app.link.remove({ url: STUDIO });

  const before = requests.length;

  await app.conversations.message(chat.key, 'Hand it to mac', 'followUp', 'request-again');
  await settleChat(app, chat.key);
  await app.conversations.message(chat.key, 'And the views?', 'followUp', 'request-views');
  await settleChat(app, chat.key);

  const after = requests.slice(before);

  expect(after.map(aboutInstances)).toEqual(after.map(() => UNLINKED));
  expect(
    new Set(after.map(({ tools }) => JSON.stringify(tools.get(TOOL_NAMES.hand_off)))).size,
  ).toBe(1);
  expect(results[1]).toContain("This instance isn't linked to another one now");

  const drawn = (await app.conversations.snapshot(chat.key)).messages.flatMap((message) =>
    message.toolName === TOOL_NAMES.hand_off && message.toolPhase === 'result'
      ? (startedChat(toolOutputText(message.text)) ?? [])
      : [],
  );

  expect(drawn).toEqual([expect.objectContaining({ key: 'chat-remote' })]);
});

test('a message that mentions an instance starts the chat there as it is sent, once', async () => {
  const { app, owner, owned, sent } = await fixture((url) =>
    url === `${MAC}${LINK_CHAT_PATH}` ? { key: 'chat-remote', summary: BRIEF } : undefined,
  );

  const chat = await app.chats.createChat({ content: 'Plan the release', mode: 'folder' }, owner);
  const asked = () => sent.filter((item) => item.url === `${MAC}${LINK_CHAT_PATH}`);

  const message = {
    content: '@mac run the migration audit.',
    requestId: 'request-audit',
    handOff: { instances: [MAC], prompt: 'run the migration audit.' },
  };

  expect((await owned(`/api/tickets/${chat.key}/messages`, message)).status).toBe(202);
  expect((await owned(`/api/tickets/${chat.key}/messages`, message)).status).toBe(202);
  expect(asked()).toHaveLength(1);
  expect(asked()[0]?.body).toEqual({
    idempotencyKey: 'request-audit-0',
    prompt: 'run the migration audit.',
    word: { id: 'request-audit', age: expect.any(Number) },
    origin: { key: chat.key, summary: 'Plan the release', path: `/chat/${chat.key}` },
  });

  const snapshot = await app.conversations.snapshot(chat.key);

  expect(snapshot.handOffs).toEqual([
    {
      id: 'request-audit-0',
      instance: { url: MAC, name: 'Mac' },
      status: 'started',
      chat: { key: 'chat-remote', summary: BRIEF },
    },
  ]);
  expect(snapshot.messages.find((item) => item.text.startsWith('@mac'))).toMatchObject({
    text: message.content,
    sendOutcome: { ids: ['request-audit-0'] },
  });
});

test("a new chat's first message hands its words to the instance, not its mentions", async () => {
  const { app, owner, sent } = await fixture((url) =>
    url === `${MAC}${LINK_CHAT_PATH}` ? { key: 'chat-remote', summary: BRIEF } : undefined,
  );

  const chat = await app.chats.createChat(
    {
      content: '@mac use @anthropic/claude-opus-5-5:medium to tell me a joke',
      mode: 'folder',
      handOff: {
        instances: [MAC],
        model: { provider: 'anthropic', modelId: 'claude-opus-5-5', thinkingLevel: 'medium' },
        prompt: 'use Claude Opus 5.5 (medium thinking) to tell me a joke',
      },
    },
    owner,
  );

  expect(sent.find((item) => item.url === `${MAC}${LINK_CHAT_PATH}`)?.body).toEqual({
    word: { id: chat.key, age: expect.any(Number) },
    idempotencyKey: `${chat.key}-0`,
    prompt: 'use Claude Opus 5.5 (medium thinking) to tell me a joke',
    model: { provider: 'anthropic', modelId: 'claude-opus-5-5', thinkingLevel: 'medium' },
    origin: {
      key: chat.key,
      summary: 'use @anthropic/claude-opus-5-5:medium to tell me a joke',
      path: `/chat/${chat.key}`,
    },
  });
});

test("a model the other instance can't use fails clearly, and a retry on its default starts it", async () => {
  const { app, owner, owned, request, sent } = await fixture((url, body) => {
    if (url !== `${MAC}${LINK_CHAT_PATH}`) return undefined;

    return z.object({ model: z.looseObject({}) }).safeParse(body).success
      ? Response.json(
          { error: "anthropic/claude-opus-5-5 isn't signed in on this instance." },
          { status: 400 },
        )
      : { key: 'chat-remote', summary: BRIEF };
  });

  const refused = await request(LINK_CHAT_PATH, {
    prompt: BRIEF,
    model: { provider: 'anthropic', modelId: 'claude-opus-5-5' },
    origin: { key: 'chat-origin', summary: 'Plan', path: '/chat/chat-origin' },
  });

  expect(refused.status).toBe(400);
  expect(await refused.json()).toEqual({
    code: 'invalid-request',
    error: "anthropic/claude-opus-5-5 isn't available on this instance.",
  });

  const chat = await app.chats.createChat({ content: 'Plan the release', mode: 'folder' }, owner);

  await owned(`/api/tickets/${chat.key}/messages`, {
    content: '@mac use @anthropic/claude-opus-5-5 for the audit',
    requestId: 'request-opus',
    handOff: {
      instances: [MAC],
      model: { provider: 'anthropic', modelId: 'claude-opus-5-5' },
      prompt: 'use Claude Opus 5.5 for the audit',
    },
  });

  expect((await app.conversations.snapshot(chat.key)).handOffs?.[0]).toMatchObject({
    status: 'failed',
    model: { provider: 'anthropic', modelId: 'claude-opus-5-5' },
    error: "anthropic/claude-opus-5-5 isn't signed in on this instance.",
  });

  const again = await owned(`/api/tickets/${chat.key}/hand-offs/retry`, { id: 'request-opus-0' });

  expect(await again.json()).toMatchObject({ status: 'failed' });

  const fallback = await owned(`/api/tickets/${chat.key}/hand-offs/retry`, {
    id: 'request-opus-0',
    withoutModel: true,
  });

  expect(await fallback.json()).toEqual({
    id: 'request-opus-0',
    instance: { url: MAC, name: 'Mac' },
    status: 'started',
    chat: { key: 'chat-remote', summary: BRIEF },
  });

  const tries = sent.filter((item) => item.url === `${MAC}${LINK_CHAT_PATH}`);

  expect(tries.at(-1)?.body).not.toHaveProperty('model');
  expect(tries.map(({ body }) => body)).toEqual(
    Array.from({ length: 3 }, () =>
      expect.objectContaining({ word: expect.objectContaining({ id: 'request-opus' }) }),
    ),
  );
});

test('a hand-off retry after a lost response admits one remote chat, even concurrently', async () => {
  const { app, request } = await fixture(() => ({ reported: true }));

  const body = {
    idempotencyKey: 'send-1-0',
    prompt: BRIEF,
    origin: { key: 'chat-origin', summary: 'Plan the release', path: '/chat/chat-origin' },
  };

  const replies = await Promise.all([request(LINK_CHAT_PATH, body), request(LINK_CHAT_PATH, body)]);
  const chats = await Promise.all(replies.map((response) => response.json()));

  expect(CHAT_ID.test(chats[0].key)).toBe(true);
  expect(chats[1]).toEqual(chats[0]);
  expect(await (await request(LINK_CHAT_PATH, body)).json()).toEqual(chats[0]);
  expect((await app.dashboard()).chats).toHaveLength(1);
  expect(
    (await app.harness.inspect(BACKGROUND_CONTEXT)).tasks.filter(
      ({ record }) => record.kind === 'durable.linked-report',
    ),
  ).toHaveLength(1);
});

const HOUR = 60 * 60_000;

const watchReports = async () => {
  const context = BACKGROUND_CONTEXT;

  const chat: { read: () => ChatTurn; refuse?: Error; missing?: boolean } = {
    read: () => answered('first'),
  };

  const reports: string[] = [];
  const waits: (LinkedWaiting | undefined)[] = [];
  let clock = 0;
  let reads = 0;

  const task = createLinkedReportTask({
    readTurn: async () => {
      reads++;

      return chat.read();
    },
    waitForIdle: async () => true,
    isVmGone: async () => false,
    isVmMissing: async () => chat.missing ?? false,
    send: async (_url, report) => {
      if (chat.refuse) throw chat.refuse;

      reports.push(
        report.removed ? `(${report.owed ? 'owed' : 'removed'}) ${report.report}` : report.report,
      );
      waits.push(report.waiting);
    },
  });

  const registry = createRegistry();

  registry.install(defineExtension({ name: 'linked-report-test', tasks: [task] }));

  const harness = await Harness.open(
    new MemoryStorage(),
    { registry, models: createModels(), now: () => clock },
    context,
  );

  cleanups.push(() => harness.close(context));

  const root = await harness.root(context);

  const id: TaskId<string> = await root.commit(
    (tx) =>
      tx.createTask(
        task,
        {
          chat: 'chat-here',
          summary: BRIEF,
          to: { url: MAC, key: 'chat-origin' },
          vm: '/work/shop',
        },
        { ownership: { kind: 'conversation' }, background: true },
      ),
    context,
  );

  const step = async (ms: number) => {
    const before = reads;

    clock += ms;
    harness.resume();
    await eventually(
      async () => {
        const record = (await harness.inspect(context)).tasks.find((item) => item.record.id === id);

        return reads > before && record?.record.state.status !== 'running';
      },
      { message: 'Timed out waiting for the watcher to look again.' },
    );
  };

  await step(0);

  return {
    chat,
    reports,
    waits,
    step,
    outcome: async () => (await harness.waitForTask(id, context)).state.outcome,
  };
};

const answered = (text: string): ChatTurn => ({
  status: 'waiting',
  messages: [{ id: text, role: 'assistant', text }],
});

test("a linked report keeps waiting through a chat it can't read yet, and ends once it's gone", async () => {
  const { chat, reports, waits, step, outcome } = await watchReports();

  chat.read = () => {
    throw new Error('Fixture storage is busy.');
  };
  await step(HOUR);

  chat.read = () => answered('second');
  await step(HOUR);
  expect(reports).toEqual(['first', 'second']);

  chat.read = () => {
    throw new RequestError('not-found', 'Ticket not found.');
  };
  chat.refuse = new RequestError('unavailable', 'Mac is asleep.');
  await step(HOUR);
  chat.refuse = undefined;
  await step(HOUR);
  expect(reports).toEqual([
    'first',
    'second',
    '(removed) This chat is gone, because it was removed.',
  ]);
  expect(waits.at(-1)).toBeUndefined();
  expect(await outcome()).toEqual({ status: 'completed', result: 'removed' });
});

test('a chat removed while it works on more says that its answer is still owed', async () => {
  const { chat, reports, step } = await watchReports();

  chat.read = () => ({ status: 'running', messages: [] });
  await step(HOUR);
  chat.read = () => {
    throw new RequestError('not-found', 'Ticket not found.');
  };
  await step(HOUR);
  expect(reports).toEqual(['first', '(owed) This chat is gone, because it was removed.']);
});

test('a VM missing from one look isn’t gone, and one still missing in the next is', async () => {
  const { chat, reports, step } = await watchReports();

  const unlist = () => {
    chat.missing = true;
    chat.read = () => {
      throw new RequestError('unavailable', 'devvm doesn’t list it.');
    };
  };

  for (const answer of ['second', 'third']) {
    unlist();
    await step(HOUR);
    chat.missing = false;
    chat.read = () => answered(answer);
    await step(HOUR);
  }

  expect(reports).toEqual(['first', 'second', 'third']);

  unlist();
  await step(HOUR);
  expect(reports).toHaveLength(3);
  await step(HOUR);
  expect(reports.at(-1)).toBe('(removed) This chat is gone, because its VM was deleted.');
});

test('a linked report still goes back after a quiet week', async () => {
  const { chat, reports, step } = await watchReports();

  await step(8 * 24 * HOUR);
  chat.read = () => answered('next week');
  await step(HOUR);

  expect(reports).toEqual(['first', 'next week']);
});

test("a linked report retries an instance that's asleep or doesn't recognize this one, and stops once it refuses", async () => {
  const { chat, reports, step, outcome } = await watchReports();

  chat.read = () => answered('second');
  chat.refuse = new RequestError('unavailable', 'Mac is asleep.');
  await step(HOUR);
  await step(2 * 24 * HOUR);
  chat.refuse = new PeerRefusedError('unrecognized', "Mac doesn't recognize this instance.");
  await step(HOUR);

  chat.refuse = undefined;
  await step(HOUR);
  expect(reports).toEqual(['first', 'second']);

  chat.read = () => answered('third');
  chat.refuse = new PeerRefusedError('refused', 'That chat is gone.');
  await step(HOUR);
  expect(await outcome()).toEqual({ status: 'completed', result: 'rejected' });
});

test("a linked report gives up on an instance that hasn't recognized this one for a day", async () => {
  const { chat, reports, step, outcome } = await watchReports();
  const unrecognized = new PeerRefusedError('unrecognized', "Mac doesn't recognize this instance.");

  chat.read = () => answered('second');
  chat.refuse = unrecognized;
  await step(HOUR);
  await step(23 * HOUR);
  chat.refuse = undefined;
  await step(HOUR);
  expect(reports).toEqual(['first', 'second']);

  chat.read = () => answered('third');
  chat.refuse = unrecognized;
  await step(HOUR);
  chat.refuse = new RequestError('unavailable', 'Mac is asleep.');
  await step(23 * HOUR);
  chat.refuse = unrecognized;
  await step(HOUR);
  expect(await outcome()).toEqual({ status: 'completed', result: 'rejected' });
});

test('a new chat hands off only once it exists, and a send only once its files check out', async () => {
  const { app, owner, owned, sent } = await fixture(() => ({ key: 'chat-remote', summary: BRIEF }));
  const handOff = { instances: [MAC], prompt: 'Audit remotely.' };
  const remote = () => sent.filter(({ url }) => url === `${MAC}${LINK_CHAT_PATH}`);
  const admission = spyOn(app.root, 'commit').mockRejectedValueOnce(new Error('Admission failed.'));

  try {
    await expect(
      app.chats.createChat({ content: 'Audit it.', mode: 'folder', handOff }, owner),
    ).rejects.toThrow('Admission failed.');
  } finally {
    admission.mockRestore();
  }

  expect(remote()).toEqual([]);

  const chat = await app.chats.createChat({ content: 'Prepare.', mode: 'folder' }, owner);

  const response = await owned(`/api/tickets/${chat.key}/messages`, {
    content: 'Audit it.',
    requestId: 'invalid-files',
    handOff,
    fileMentions: [{ folder: '/other-folder', path: 'private.txt' }],
  });

  expect(response.status).toBe(400);
  expect(remote()).toEqual([]);
});

test('a linked report says what the chat waits on the owner for there, and nothing once it answers', async () => {
  const { chat, waits, step } = await watchReports();

  chat.read = () => ({
    status: 'waiting',
    messages: [
      {
        id: 'ask',
        role: 'tool',
        text: '',
        toolName: 'ask',
        toolPhase: 'call',
        toolArguments: JSON.stringify({ question: 'Which branch?', options: [] }),
      },
    ],
  });
  await step(HOUR);
  chat.read = () => ({ ...answered('approve'), status: 'approval' });
  await step(HOUR);
  chat.read = () => ({ ...answered('failed'), failed: true });
  await step(HOUR);
  chat.read = () => answered('done');
  await step(HOUR);

  expect(waits).toEqual([undefined, 'question', 'approval', 'failure', undefined]);
});

test('a linked report names what a council or split waits for from the owner there', async () => {
  const { chat, reports, waits, step } = await watchReports();

  chat.read = () => ({ ...answered('It is on a card.'), waits: 'Proposed the co-review council.' });
  await step(HOUR);
  chat.read = () => answered('It is on a card.');
  await step(HOUR);

  expect(reports.slice(1)).toEqual([
    "It is on a card.\n\nIt's waiting for the owner there: Proposed the co-review council.",
    'It no longer waits for the owner there.',
  ]);
  expect(waits.slice(1)).toEqual(['question', undefined]);
});

const ORIGIN = { key: 'chat-origin', summary: 'Plan the release', path: '/chat/chat-origin' };

test('a chat a linked conversation started here carries on when it asks: revived, on the model it names', async () => {
  const { app, request } = await fixture((url) =>
    url === `${MAC}${LINK_REPORT_PATH}` ? { reported: true } : undefined,
  );

  const model = { provider: 'fixture', modelId: 'fixture', thinkingLevel: 'high' };

  const chat = (await (
    await request(LINK_CHAT_PATH, {
      idempotencyKey: 'send-1-0',
      prompt: BRIEF,
      model,
      origin: ORIGIN,
    })
  ).json()) as { key: string; summary: string };

  await settleChat(app, chat.key);
  await setArchived(app.context, { key: chat.key, archived: true });

  const carry = (body: object) =>
    request(LINK_CHAT_PATH, {
      prompt: 'And the views?',
      origin: ORIGIN,
      continue: chat.key,
      ...body,
    });

  expect((await carry({ origin: { ...ORIGIN, key: 'chat-other' } })).status).toBe(400);
  expect(
    await (await carry({ model: { provider: 'anthropic', modelId: 'claude-opus-5-5' } })).json(),
  ).toMatchObject({ error: "anthropic/claude-opus-5-5 isn't available on this instance." });

  const again = { idempotencyKey: 'send-2-0', model: { ...model, thinkingLevel: 'low' } };

  const carried = await (await carry(again)).json();

  expect(carried).toEqual({ ...chat, message: expect.stringMatching(/^linked-continue:/) });
  expect(await (await carry(again)).json()).toEqual(carried);
  await settleChat(app, chat.key);

  const snapshot = await app.conversations.snapshot(chat.key);

  expect(snapshot.agent.thinkingLevel).toBe('low');
  expect(snapshot.messages.filter(({ text }) => text === 'And the views?')).toHaveLength(1);
  expect(snapshot.messages.at(-1)?.text).toBe('Views are fine.');

  const [listed] = (await app.dashboard()).chats ?? [];

  expect(listed).toMatchObject({
    key: chat.key,
    linkedFrom: { instance: { url: MAC, name: 'Mac' }, chat: ORIGIN },
  });
  expect(listed?.archivedAt).toBeUndefined();
  expect(listed?.unseenCompletion).toBeUndefined();
  expect(listed && needsOwner(listed)).toBe(false);
  expect(
    (await app.harness.inspect(BACKGROUND_CONTEXT)).tasks.filter(
      ({ record }) => record.kind === 'durable.linked-report',
    ),
  ).toHaveLength(1);
});

test('a chat whose watcher ended, as when its report was refused, is watched again when carried on', async () => {
  let refuse = true;
  const reported: unknown[] = [];

  const { app, request } = await fixture((url, body) => {
    if (url !== `${MAC}${LINK_REPORT_PATH}`) return undefined;

    if (refuse) return Response.json({ error: 'Unknown linked instance.' }, { status: 400 });

    reported.push(body);

    return { reported: true };
  });

  const watchers = async () =>
    (await app.harness.inspect(BACKGROUND_CONTEXT)).tasks
      .filter(({ record }) => record.kind === 'durable.linked-report')
      .map(({ record }) => record.state.status);

  const chat = (await (
    await request(LINK_CHAT_PATH, { idempotencyKey: 'send-1-0', prompt: BRIEF, origin: ORIGIN })
  ).json()) as { key: string };

  await settleChat(app, chat.key);
  await eventually(async () => (await watchers()).every((status) => status === 'terminal'), {
    message: 'Timed out waiting for the refused watcher to end.',
  });

  refuse = false;
  await request(LINK_CHAT_PATH, {
    idempotencyKey: 'send-2-0',
    prompt: 'And the views?',
    origin: ORIGIN,
    continue: chat.key,
  });
  await settleChat(app, chat.key);
  await eventually(async () => reported.length > 0, {
    message: 'Timed out waiting for the carried-on chat to report.',
  });

  expect(reported).toMatchObject([{ origin: ORIGIN.key, chat: { key: chat.key } }]);
});

test('the chats a linked conversation started here say how they are, to that conversation only', async () => {
  const { app, request } = await fixture(() => ({ reported: true }));

  const start = async (origin: typeof ORIGIN) =>
    ((await (await request(LINK_CHAT_PATH, { prompt: BRIEF, origin })).json()) as { key: string })
      .key;

  const mine = await start(ORIGIN);
  const other = await start({ ...ORIGIN, key: 'chat-other' });

  await settleChat(app, mine);
  await setArchived(app.context, { key: mine, archived: true });

  const states = await request(LINK_CHATS_PATH, {
    origin: ORIGIN.key,
    keys: [mine, other, 'chat-gone'],
  });

  expect(await states.json()).toEqual({
    chats: [
      {
        key: mine,
        summary: BRIEF,
        status: 'waiting',
        model: 'fixture/fixture',
        archived: true,
        updatedAt: (await app.conversations.snapshot(mine)).ticket.ended?.at,
      },
    ],
  });
  expect((await request(LINK_CHATS_PATH, { origin: ORIGIN.key, keys: [] }, {})).status).toBe(401);
});

test('a chat carries on a chat it started on another instance, which lists them as they are there', async () => {
  const states: { chats: object[] } = { chats: [] };
  let started = 0;
  let offline = false;

  const { app, owner, owned, sent } = await fixture((url, body) => {
    const { continue: carried } = (body ?? {}) as { continue?: string };

    if (url === `${MAC}${LINK_CHAT_PATH}`) {
      return { key: carried ?? `chat-remote-${++started}`, summary: BRIEF };
    }

    if (url === `${MAC}${LINK_CHATS_PATH}`) return offline ? undefined : states;

    return url === `${MAC}${LINK_NOW_PATH}` ? { items: [] } : undefined;
  });

  const chat = await app.chats.createChat({ content: 'Plan the release', mode: 'folder' }, owner);

  const send = (content: string, requestId: string, handOff: object) =>
    owned(`/api/tickets/${chat.key}/messages`, { content, requestId, handOff });

  await send('@mac run the audit', 'request-audit', { instances: [MAC], prompt: 'run the audit' });
  await send('@mac check the views', 'request-views', {
    instances: [MAC],
    prompt: 'check the views',
  });

  const at = (minutes: number) => new Date(Date.UTC(2026, 10, 11, 9, minutes)).toISOString();

  states.chats = [
    {
      key: 'chat-remote-1',
      summary: 'Audit',
      status: 'running',
      model: 'fixture/fixture',
      updatedAt: at(5),
    },
    { key: 'chat-remote-2', summary: BRIEF, status: 'waiting', archived: true, updatedAt: at(1) },
  ];

  const instance = { url: MAC, name: 'Mac' };

  expect(await app.remoteChats.list(chat.key)).toEqual([
    {
      instance,
      key: 'chat-remote-1',
      summary: 'Audit',
      number: 1,
      state: { status: 'running', model: 'fixture/fixture', updatedAt: at(5) },
    },
    {
      instance,
      key: 'chat-remote-2',
      summary: BRIEF,
      number: 2,
      state: { status: 'waiting', archived: true, updatedAt: at(1) },
    },
  ]);

  states.chats = states.chats.slice(0, 1);
  expect((await app.remoteChats.list(chat.key)).map(({ key }) => key)).toEqual(['chat-remote-1']);
  offline = true;
  expect(await app.remoteChats.list(chat.key)).toEqual([
    { instance, key: 'chat-remote-2', summary: BRIEF, number: 2 },
    { instance, key: 'chat-remote-1', summary: BRIEF, number: 1 },
  ]);

  const model = { provider: 'fixture', modelId: 'fixture', thinkingLevel: 'low' as const };

  await send('@mac:1 use @fixture/fixture:low. And the views?', 'request-more', {
    instances: [],
    chats: [{ url: MAC, key: 'chat-remote-1' }],
    model,
    prompt: 'And the views?',
  });

  expect(sent.filter((item) => item.url === `${MAC}${LINK_CHAT_PATH}`).at(-1)?.body).toEqual({
    word: { id: 'request-more', age: expect.any(Number) },
    idempotencyKey: 'request-more-0',
    prompt: 'And the views?',
    model,
    origin: { key: chat.key, summary: 'Plan the release', path: `/chat/${chat.key}` },
    continue: 'chat-remote-1',
  });
  expect((await app.conversations.snapshot(chat.key)).handOffs?.at(-1)).toEqual({
    id: 'request-more-0',
    instance,
    model,
    status: 'started',
    continued: true,
    chat: { key: 'chat-remote-1', summary: BRIEF },
  });
});

test("a report that a chat on another instance waits on the owner makes the asking chat's Needs you row", async () => {
  const states: { chats: object[] } = { chats: [] };

  const { app, owner, request } = await fixture((url) => {
    if (url === `${MAC}${LINK_CHATS_PATH}`) return states;

    return url === `${MAC}${LINK_NOW_PATH}` ? { items: [] } : undefined;
  });

  const chat = await app.chats.createChat({ content: 'Plan the release', mode: 'folder' }, owner);

  const report = (state: string, waiting?: LinkedWaiting) =>
    request(LINK_REPORT_PATH, {
      origin: chat.key,
      chat: { key: 'chat-remote', summary: BRIEF },
      state,
      report: 'Which branch?',
      ...(waiting ? { waiting } : {}),
    });

  const asking = async () => {
    await settleChat(app, chat.key);

    return (await app.dashboard()).chats?.find((item) => item.key === chat.key);
  };

  expect((await report('waiting:1', 'question')).status).toBe(200);
  expect((await asking())?.remoteWaiting).toEqual({
    instance: { url: MAC, name: 'Mac' },
    chat: { key: 'chat-remote', summary: BRIEF },
    kind: 'question',
  });

  const waiting = await asking();

  expect(waiting && needsOwner(waiting)).toBe(true);

  await report('waiting:2');
  expect((await asking())?.remoteWaiting).toBeUndefined();

  await report('failed:3', 'failure');
  expect((await asking())?.remoteWaiting?.kind).toBe('failure');

  const messages = (await app.conversations.snapshot(chat.key)).messages.length;

  const removed = {
    origin: chat.key,
    chat: { key: 'chat-remote', summary: BRIEF },
    state: 'removed',
    report: 'This chat is gone, because it was removed.',
    removed: true,
  };

  expect((await request(LINK_REPORT_PATH, removed)).status).toBe(200);
  expect((await asking())?.remoteWaiting).toBeUndefined();
  expect((await app.conversations.snapshot(chat.key)).messages).toHaveLength(messages);

  expect((await request(LINK_REPORT_PATH, { ...removed, owed: true })).status).toBe(200);
  await asking();
  expect(
    (await app.conversations.snapshot(chat.key)).messages.filter(
      ({ text }) => text === removed.report,
    ),
  ).toHaveLength(1);

  await report('failed:4', 'failure');
  expect((await asking())?.remoteWaiting?.kind).toBe('failure');
  expect(await app.remoteChats.list(chat.key)).toEqual([]);
  expect((await asking())?.remoteWaiting).toBeUndefined();
});

test('hand_off carries on a chat this conversation started on another instance, by its key', async () => {
  const { app, owner, sent, results } = await fixture((url, body) =>
    url === `${MAC}${LINK_CHAT_PATH}`
      ? { key: (body as { continue?: string }).continue ?? 'chat-remote', summary: BRIEF }
      : undefined,
  );

  const chat = await app.chats.createChat({ content: 'Hand it to mac', mode: 'folder' }, owner);

  await settleChat(app, chat.key);
  await app.conversations.message(chat.key, 'Check on chat-remote', 'followUp', 'request-check');
  await settleChat(app, chat.key);

  expect(results[1]).toBe(
    `Continued the chat "${BRIEF}" (chat-remote) on Mac: ${MAC}/chat/chat-remote. Its answer comes back here as a report when it finishes.`,
  );
  expect(sent.filter((item) => item.url === `${MAC}${LINK_CHAT_PATH}`).at(-1)?.body).toMatchObject({
    prompt: 'How is it going?',
    continue: 'chat-remote',
  });

  await app.conversations.message(chat.key, 'Check on chat-nowhere', 'followUp', 'request-nowhere');
  await settleChat(app, chat.key);
  expect(results[2]).toContain(`Its chats on other instances: Mac "${BRIEF}" (chat-remote).`);
});

test("each thing the owner writes is their word once in a chat elsewhere, however late it's passed on", async () => {
  const { app, owner, sent } = await fixture((url, body) =>
    url === `${MAC}${LINK_CHAT_PATH}`
      ? { key: (body as { continue?: string }).continue ?? 'chat-remote', summary: BRIEF }
      : undefined,
  );

  const chat = await app.chats.createChat({ content: 'Hand it to mac', mode: 'folder' }, owner);

  await settleChat(app, chat.key);

  const conversation = await app.harness.conversation(
    await app.conversations.conversationId(chat.key),
    BACKGROUND_CONTEXT,
  );

  const passedOn = async () => {
    await conversation?.submit(
      {
        type: 'input',
        content: 'Check on chat-remote',
        whenBusy: 'followUp',
        requestId: crypto.randomUUID(),
      },
      BACKGROUND_CONTEXT,
    );
    await settleChat(app, chat.key);

    return sent.filter((item) => item.url === `${MAC}${LINK_CHAT_PATH}`).at(-1)?.body;
  };

  expect(await passedOn()).not.toHaveProperty('word');

  await app.conversations.message(chat.key, 'Take the second one', 'followUp', 'request-pick');
  await settleChat(app, chat.key);
  await app.linkedChats.reportFor(
    { url: MAC, name: 'Mac' },
    {
      origin: chat.key,
      chat: { key: 'chat-remote', summary: BRIEF },
      state: 'waiting:1',
      waiting: 'question',
      report: 'Which one?',
    },
  );
  await settleChat(app, chat.key);

  const word = { id: 'request-pick' };

  expect(await passedOn()).toMatchObject({ continue: 'chat-remote', word });
  expect(await passedOn()).toMatchObject({ continue: 'chat-remote', word });
});

test('a linked instance hands a notice to the desktop app here through the signed API', async () => {
  const { app, request } = await fixture(() => undefined);
  const shown: string[] = [];

  app.push.listen({
    desktop: true,
    show: (notice) => {
      shown.push(notice.path);

      return true;
    },
    withdraw: () => {},
  });

  const notice = {
    title: 'Morning briefing',
    body: 'Replied',
    path: '/chat/chat-mac',
    tag: 'chat-mac',
    instance: { url: MAC, name: 'MacBook' },
  };

  expect((await request(PUSH_DESKTOP_PATH, notice, {})).status).toBe(401);
  expect((await request(PUSH_DESKTOP_PATH, notice)).status).toBe(200);
  expect(shown).toEqual(['/chat/chat-mac']);
});

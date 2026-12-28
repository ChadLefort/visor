import { afterEach, expect, it } from 'bun:test';

import type { ConversationId } from '@earendil-works/pi-durable';
import { TasksClientExtension } from '@modelcontextprotocol/client/ext/tasks';
import { eventually } from '@visor/testing/eventually.fixture';

import type { McpToolResult } from './agent-mcp';
import { answers, closeAgentMcp, connect, openAgentMcp, serve, tool } from './agent-mcp.fixture';

afterEach(closeAgentMcp);

const open = async () => {
  const calls: { signal: AbortSignal; settle: (text: string) => void }[] = [];

  const app = openAgentMcp(
    async () => [
      tool('todos', answers('ok')),
      tool('run_script', (_args, signal) => {
        const result = Promise.withResolvers<McpToolResult>();

        calls.push({
          signal,
          settle: (text) =>
            result.resolve({ content: [{ type: 'text', text }], isError: text === 'failed' }),
        });

        return result.promise;
      }),
    ],
    { taskAfterMs: 20, progressMs: 10 },
  );

  const url = serve(app);

  const taskClient = async (token: string) => {
    const tasks = new TasksClientExtension();

    await connect(url, token, { extensions: [tasks] });

    return tasks;
  };

  const { token } = await app.tokens.clients.create({ name: 'Claude Code', tier: 'automation' });

  return { app, url, token, calls, taskClient };
};

const slow = { name: 'run_script', arguments: { count: 1 } };

const post = (url: URL, token: string, method: string, params: object, name?: string) =>
  fetch(url, {
    method: 'POST',
    headers: {
      authorization: `Bearer ${token}`,
      'content-type': 'application/json',
      accept: 'application/json, text/event-stream',
      'mcp-protocol-version': '2026-07-28',
      'mcp-method': method,
      ...(name ? { 'mcp-name': name } : {}),
    },
    body: JSON.stringify({
      jsonrpc: '2.0',
      id: 1,
      method,
      params: {
        ...params,
        _meta: {
          'io.modelcontextprotocol/protocolVersion': '2026-07-28',
          'io.modelcontextprotocol/clientCapabilities': {},
        },
      },
    }),
  });

it('tells a client without tasks that a slow call is still running, then answers it', async () => {
  const { url, token, calls } = await open();
  const client = await connect(url, token);
  const heard: number[] = [];

  const call = client.callTool(slow, { onprogress: ({ progress }) => heard.push(progress) });

  await eventually(() => heard.length >= 2);
  calls[0]?.settle('done');

  expect(await call).toMatchObject({ content: [{ text: 'done' }] });
  expect(heard.slice(0, 2)).toEqual([1, 2]);
});

it('starts to answer a slow call before the tool is done, whatever the client asked for', async () => {
  const { url, token, calls } = await open();

  const response = await post(url, token, 'tools/call', slow, slow.name);

  expect(response.status).toBe(200);

  await eventually(() => calls.length === 1);
  calls[0]?.settle('done');

  expect(await response.text()).toContain('done');
});

it('refuses a client without tasks one with the status the spec gives that error', async () => {
  const { url, token } = await open();
  const response = await post(url, token, 'tasks/get', { taskId: 'task-1' }, 'task-1');

  expect(response.status).toBe(400);
  expect(await response.json()).toMatchObject({ error: { code: -32_021 } });
});

it('hands a client that takes tasks one for a slow call only, and its result once it is done', async () => {
  const { token, calls, taskClient } = await open();
  const tasks = await taskClient(token);

  expect(await tasks.callTool({ name: 'todos', arguments: { count: 1 } })).toMatchObject({
    kind: 'result',
    result: { content: [{ text: 'ok' }] },
  });

  for (const [index, text] of ['done', 'failed'].entries()) {
    const started = await tasks.callTool(slow);

    if (started.kind !== 'task') throw new Error('The slow call came back without a task.');

    const { taskId } = started.task;

    expect((await tasks.get(taskId)).status).toBe('working');
    expect(calls[index]?.signal.aborted).toBe(false);

    calls[index]?.settle(text);

    // oxlint-disable-next-line visor/comments -- the tasks spec keeps `failed` for protocol errors, not a tool's own
    expect(await tasks.waitFor(taskId, { pollIntervalMs: 5 })).toMatchObject({
      status: 'completed',
      result: { content: [{ text }], ...(text === 'failed' ? { isError: true } : {}) },
    });
  }
});

it('stops the call when its task is cancelled, and lets no other caller reach the task', async () => {
  const { app, token, calls, taskClient } = await open();
  const tasks = await taskClient(token);
  const other = await app.tokens.clients.create({ name: 'Codex', tier: 'automation' });
  const strangers = [other.token, app.tokens.openChat(7 as ConversationId)];
  const started = await tasks.callTool(slow);

  if (started.kind !== 'task') throw new Error('The slow call came back without a task.');

  const { taskId } = started.task;

  for (const stranger of strangers) {
    const theirs = await taskClient(stranger);

    await expect(theirs.get(taskId)).rejects.toThrow('Task not found');
    await expect(theirs.cancel(taskId)).rejects.toThrow('Task not found');
  }

  expect(calls[0]?.signal.aborted).toBe(false);

  await tasks.cancel(taskId);

  expect(calls[0]?.signal.aborted).toBe(true);
  expect((await tasks.get(taskId)).status).toBe('cancelled');
});

it("stops a removed client's calls and tasks, and leaves another's alone", async () => {
  const { app, url, token, calls, taskClient } = await open();
  const other = await app.tokens.clients.create({ name: 'Codex', tier: 'automation' });
  const waiting = await post(url, token, 'tools/call', slow, slow.name);

  await eventually(() => calls.length === 1);

  const task = await (await taskClient(token)).callTool(slow);

  expect(task.kind).toBe('task');

  await (await taskClient(other.token)).callTool(slow);
  await app.tokens.clients.revoke('Claude Code');
  await eventually(() => Boolean(calls[0]?.signal.aborted));

  expect(calls.map(({ signal }) => signal.aborted)).toEqual([true, true, false]);
  expect(await waiting.text()).not.toContain('result');
});

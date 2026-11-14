import { afterEach, expect, test } from 'bun:test';
import { execFileSync } from 'node:child_process';
import { constants } from 'node:fs';
import { chmod, mkdtemp, open, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { BACKGROUND_CONTEXT } from '@earendil-works/chord/context';
import { fauxAssistantMessage } from '@earendil-works/pi-ai/providers/faux';
import { configure, MemoryStorage } from '@earendil-works/pi-durable';
import type { ShellCommand } from '@visor/shared/shell-command';
import { applyPatch } from '@visor/shared/snapshot-patch';
import { eventually } from '@visor/testing/eventually.fixture';

import { createApiHandler } from '@/server/api';
import { createAuthFixture } from '@/server/auth/auth.fixture';
import type { Application } from '@/server/runtime/application';
import { createFixtureModels, openFixtureApplication } from '@/server/runtime/application.fixture';
import { loadConfig } from '@/server/runtime/config.fixture';
import { WorkspaceDoc } from '@/server/workflow/documents';

const context = BACKGROUND_CONTEXT;
const cleanups: (() => Promise<void>)[] = [];

afterEach(async () => {
  for (const close of cleanups.splice(0).reverse()) await close();
});

const fixture = async (persistent = false) => {
  const root = await mkdtemp(join(tmpdir(), 'pi-owner-shell-'));
  const config = loadConfig({ VISOR_DATABASE: join(root, 'state.sqlite'), JIRA_WORKSPACE: root });
  const models = createFixtureModels();
  const storage = new MemoryStorage();
  const executable = join(root, 'visor-fixture');

  const open = () =>
    openFixtureApplication({
      config,
      storage: persistent ? undefined : storage,
      modelOptions: models.options,
      workspaceExecutable: executable,
    });

  const app = await open();
  const owner = await createAuthFixture(config.origin);
  const api = createApiHandler(app, config, owner.auth);

  cleanups.push(async () => {
    await api.close();
    await app.close();
    await owner.close();
    await rm(root, { recursive: true, force: true });
  });

  const request = (path: string, body?: unknown, cookie?: string, signal?: AbortSignal) =>
    api.fetch(
      new Request(`${config.origin}/api/${path}`, {
        method: body === undefined ? 'GET' : 'POST',
        headers: {
          Host: new URL(config.origin).host,
          Origin: config.origin,
          ...(cookie ? { Cookie: cookie } : {}),
        },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
        signal,
      }),
    );

  const signed = await request('auth/sign-in/username', owner.credentials);
  const cookie = signed.headers.get('set-cookie')?.split(';')[0];

  if (!cookie) throw new Error('Missing fixture session.');

  await app.jira.createTicket({ key: 'PROJ-1', summary: 'Shell fixture', description: '' });

  const id = await app.conversations.conversationId('PROJ-1');
  const conversation = await app.harness.conversation(id, context);

  await conversation?.waitForIdle(context);
  await app.harness.commit((tx) => configure(tx, id, { cwd: root }), context);

  return { app, root, models, id, conversation: conversation!, request, cookie, open, executable };
};

// A running command's output streams beside its message, which shows it as it started.
const shell = async (app: Application, requestId: string) => {
  const snapshot = await app.conversations.snapshot('PROJ-1');
  const message = snapshot.messages.find((item) => item.shell?.requestId === requestId);

  return message && (snapshot.shells?.[message.id] ?? message.shell);
};

const waitShell = (
  app: Application,
  requestId: string,
  check: (command: ShellCommand) => boolean,
) =>
  eventually(
    async () => {
      const command = await shell(app, requestId);

      return command && check(command) ? command : undefined;
    },
    { interval: 15, message: 'Shell command did not reach the expected state.' },
  );

// A pipe the command reads from, so it goes on when the test says rather than after a nap.
const gate = (root: string, name: string) => {
  const path = join(root, name);

  execFileSync('/usr/bin/mkfifo', [path]);

  return {
    read: `read _ < ${name}`,
    open: () => writeFile(path, 'go\n'),
    /** Fails if anything still waits at the gate, as a command that outlived a stop would. */
    abandoned: async () => {
      const opened = await open(path, constants.O_WRONLY | constants.O_NONBLOCK).catch(
        (error: NodeJS.ErrnoException) => {
          if (error.code === 'ENXIO') return undefined;

          throw error;
        },
      );

      await opened?.close();

      if (opened) throw new Error(`Something still waits at the ${name} gate.`);
    },
  };
};

const alive = (pid: number) => {
  try {
    process.kill(pid, 0);

    return true;
  } catch {
    return false;
  }
};

const input = (command: string, shared = true) => ({
  command,
  shared,
  requestId: crypto.randomUUID(),
});

test('owner shell requires auth, validates input, runs in the conversation cwd and preserves exit code', async () => {
  const f = await fixture();
  const sent = input('pwd; printf owner > owner.txt; printf err >&2; exit 7');

  expect((await f.request('tickets/PROJ-1/shell', sent)).status).toBe(401);
  expect((await f.request('tickets/PROJ-1/shell/stop', { requestId: sent.requestId })).status).toBe(
    401,
  );
  expect((await f.request('tickets/PROJ-1/shell', { ...sent, cwd: '/' }, f.cookie)).status).toBe(
    400,
  );
  expect(await Bun.file(join(f.root, 'owner.txt')).exists()).toBe(false);
  expect((await f.request('tickets/PROJ-1/shell', sent, f.cookie)).status).toBe(202);

  const done = await waitShell(f.app, sent.requestId, (command) => command.status === 'done');

  expect(done.output).toContain(f.root);
  expect(done.output).toContain('err');
  expect(done.exitCode).toBe(7);
  expect(done.durationMs).toBeGreaterThan(0);
  expect(await Bun.file(join(f.root, 'owner.txt')).text()).toBe('owner');
  await f.app.conversations.runShell('PROJ-1', sent);
  expect(
    (await f.app.conversations.snapshot('PROJ-1')).messages.filter(
      (message) => message.shell?.requestId === sent.requestId,
    ),
  ).toHaveLength(1);
});

type Frame = { event: string; data: Record<string, unknown>; running: boolean };

// The conversation's stream as a viewer rebuilds it: each frame, and each shell command it showed.
const watchEvents = async (f: Awaited<ReturnType<typeof fixture>>) => {
  const controller = new AbortController();
  const response = await f.request('tickets/PROJ-1/events', undefined, f.cookie, controller.signal);
  const reader = response.body!.getReader();
  let held: Record<string, unknown> | undefined;
  let pending = '';
  const decoder = new TextDecoder();
  const frames: Frame[] = [];
  const streamed: ShellCommand[] = [];

  const reading = (async () => {
    while (true) {
      const next = await reader.read();

      if (next.done) break;

      pending += decoder.decode(next.value, { stream: true });

      let edge: number;

      while ((edge = pending.indexOf('\n\n')) !== -1) {
        const frame = pending.slice(0, edge);

        pending = pending.slice(edge + 2);

        const data = frame
          .split('\n')
          .find((line) => line.startsWith('data: '))
          ?.slice(6);

        if (!data) continue;

        const value = JSON.parse(data);
        const event = frame.includes('event: patch') ? 'patch' : 'snapshot';

        held = event === 'patch' && held ? applyPatch(held, value, 'messages') : value.value;

        const shells = (held?.shells ?? {}) as Record<string, ShellCommand>;
        const messages = (held?.messages ?? []) as { id: string; shell?: ShellCommand }[];

        const commands = messages.flatMap((message) => shells[message.id] ?? message.shell ?? []);

        streamed.push(...commands);
        frames.push({
          event,
          data: value,
          running: commands.some((command) => command.status === 'running'),
        });
      }
    }
  })();

  const stop = async () => {
    controller.abort();
    await reading;

    return held;
  };

  return { frames, streamed, stop };
};

test('output streams to linked viewers and stopping kills the command without starting an agent turn', async () => {
  const f = await fixture();
  const { streamed, stop } = await watchEvents(f);
  const calls = f.models.faux.state.callCount;
  const second = gate(f.root, 'second');
  const never = gate(f.root, 'never');

  const sent = input(
    `echo $$ > shell.pid; printf first; ${second.read}; printf second; ${never.read}; touch should-not-exist`,
    false,
  );

  await f.app.conversations.runShell('PROJ-1', sent);
  await waitShell(f.app, sent.requestId, (command) => command.output.includes('first'));
  await eventually(() =>
    streamed.some((command) => command.status === 'running' && command.output === 'first'),
  );
  await second.open();
  await waitShell(f.app, sent.requestId, (command) => command.output.includes('second'));
  await f.app.conversations.stopShell('PROJ-1', sent.requestId);

  const stopped = await waitShell(f.app, sent.requestId, (command) => command.status === 'stopped');

  await eventually(() =>
    streamed.some((command) => command.status === 'stopped' && command.output.includes('second')),
  );
  await stop();

  const shellPid = Number(await Bun.file(join(f.root, 'shell.pid')).text());

  // Gone by its process, which asks nothing of the gate, and only then nothing reading the gate.
  await eventually(() => !alive(shellPid));
  await never.abandoned();
  expect(stopped.exitCode).toBeNull();
  expect(f.models.faux.state.callCount).toBe(calls);
  expect(await Bun.file(join(f.root, 'should-not-exist')).exists()).toBe(false);
});

test('a running command above newer messages streams only its output, not the transcript', async () => {
  const f = await fixture();
  const second = gate(f.root, 'second');
  const third = gate(f.root, 'third');

  const sent = input(
    `printf first; ${second.read}; printf second; ${third.read}; printf third`,
    false,
  );

  f.models.faux.setResponses([fauxAssistantMessage('Noted.')]);
  await f.app.conversations.runShell('PROJ-1', sent);
  await waitShell(f.app, sent.requestId, (command) => command.output.includes('first'));
  await f.app.conversations.message('PROJ-1', 'Meanwhile', 'steer', crypto.randomUUID());
  await f.conversation.waitForIdle(context);

  const { frames, streamed, stop } = await watchEvents(f);

  await eventually(() => frames.length > 0);
  await second.open();
  await eventually(() =>
    streamed.some((command) => command.status === 'running' && command.output.includes('second')),
  );
  await third.open();
  await waitShell(f.app, sent.requestId, (command) => command.status === 'done');
  await eventually(() => streamed.some((command) => command.status === 'done'));

  const held = await stop();
  const [first, ...rest] = frames;
  const whileRunning = rest.filter((frame) => frame.running);

  expect(first?.event).toBe('snapshot');
  expect(whileRunning.length).toBeGreaterThan(0);
  // Each tick sends the new output alone; the messages above and below it stay as they were.
  expect(whileRunning.every((frame) => frame.event === 'patch' && !frame.data.append)).toBe(true);
  expect(held?.shells).toBeUndefined();
  expect(
    (held?.messages as { shell?: ShellCommand }[]).find((message) => message.shell)?.shell,
  ).toMatchObject({ status: 'done', output: 'firstsecondthird' });
});

test('the retained tail is capped by bytes and lines and only shared commands enter the next turn', async () => {
  const f = await fixture();

  const shared = input(
    "printf shared-marker; i=0; while [ $i -lt 3000 ]; do printf 'abcdefghijklmnopqrstuvwxyz0123456789\\n'; i=$((i+1)); done; printf tail-marker",
  );

  const privateCommand = input('printf private-marker', false);
  const calls = f.models.faux.state.callCount;

  await f.app.conversations.runShell('PROJ-1', shared);

  const done = await waitShell(f.app, shared.requestId, (command) => command.status === 'done');

  expect(done.truncated).toBe(true);
  expect(Buffer.byteLength(done.output)).toBeLessThanOrEqual(50 * 1024);
  expect(done.output.split('\n').length).toBeLessThanOrEqual(2000);
  expect(done.output).toEndWith('tail-marker');
  await f.app.conversations.runShell('PROJ-1', privateCommand);
  await waitShell(f.app, privateCommand.requestId, (command) => command.status === 'done');
  expect(f.models.faux.state.callCount).toBe(calls);

  let seen = '';

  f.models.faux.setResponses([
    (transcript) => {
      seen = JSON.stringify(transcript.messages);

      return fauxAssistantMessage('Read the command.');
    },
  ]);
  await f.app.conversations.message('PROJ-1', 'What happened?', 'steer', crypto.randomUUID());
  await f.conversation.waitForIdle(context);
  expect(seen).toContain('tail-marker');
  expect(seen).toContain('shared-marker');
  expect(seen).not.toContain('private-marker');
  expect(
    (await f.app.conversations.snapshot('PROJ-1')).messages.filter((message) => message.shell),
  ).toHaveLength(2);
});

test('owner shell uses the same managed container routing as bash', async () => {
  const f = await fixture();

  await Bun.write(
    f.executable,
    `#!/bin/sh\ncat > '${f.root}/exec-input'\nprintf container-output\nexit 3\n`,
  );
  await chmod(f.executable, 0o755);
  await f.app.harness.commit(async (tx) => {
    Object.assign(await tx.doc(WorkspaceDoc, f.id), {
      mode: 'container',
      workspace: f.root,
      sourceRepo: f.root,
    });
  }, context);

  const sent = input('printf container-command');

  await f.app.conversations.runShell('PROJ-1', sent);

  const done = await waitShell(f.app, sent.requestId, (command) => command.status === 'done');
  const managed = await Bun.file(join(f.root, 'exec-input')).json();

  expect(done.output).toBe('container-output');
  expect(done.exitCode).toBe(3);
  expect(managed.workspace).toBe(f.root);
  expect(managed.cwd).toBe('.');
  expect(managed.argv.at(-1)).toBe(sent.command);
});

test('entries survive restart and an interrupted command is stopped rather than replayed', async () => {
  const f = await fixture(true);
  const sent = input('printf once >> runs; printf before-restart; sleep 20', false);

  await f.app.conversations.runShell('PROJ-1', sent);
  await waitShell(f.app, sent.requestId, (command) => command.output.includes('before-restart'));
  await f.app.close();

  const reopened = await f.open();

  cleanups.push(() => reopened.close());

  const stopped = await waitShell(
    reopened,
    sent.requestId,
    (command) => command.status === 'stopped',
  );

  expect(stopped.output).toBe('before-restart');
  expect(await Bun.file(join(f.root, 'runs')).text()).toBe('once');
});

test('shell commands finish while the agent works without interrupting it', async () => {
  const f = await fixture();
  const entered = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();

  f.models.faux.setResponses([
    async () => {
      entered.resolve();
      await release.promise;

      return fauxAssistantMessage('Agent finished.');
    },
  ]);
  await f.app.conversations.message('PROJ-1', 'Keep working', 'steer', crypto.randomUUID());
  await entered.promise;

  const calls = f.models.faux.state.callCount;
  const sent = input('printf while-working');

  await f.app.conversations.runShell('PROJ-1', sent);
  await waitShell(f.app, sent.requestId, (command) => command.status === 'done');
  expect((await f.app.conversations.snapshot('PROJ-1')).responseActivity).toBeDefined();
  expect(f.models.faux.state.callCount).toBe(calls);
  release.resolve();
  await f.conversation.waitForIdle(context);
  expect(
    (await f.app.conversations.snapshot('PROJ-1')).messages.some(
      (message) => message.text === 'Agent finished.',
    ),
  ).toBe(true);
});

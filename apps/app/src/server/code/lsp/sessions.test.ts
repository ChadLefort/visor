import { afterEach, expect, it } from 'bun:test';
import { existsSync } from 'node:fs';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { eventually } from '@visor/testing/eventually.fixture';

import { languageServer } from './servers';
import { type LspSessions } from './sessions';
import { createTrackedLspSessions } from './sessions.fixture';

const cleanups: (() => Promise<unknown> | void)[] = [];

afterEach(async () => {
  for (const clean of cleanups.splice(0)) await clean();
});

const opened = (limit?: number, idleMs?: number) => {
  const sessions = createTrackedLspSessions(limit, idleMs);

  cleanups.push(() => sessions.closeAll());

  return sessions;
};

const folder = async () => {
  const path = await mkdtemp(join(tmpdir(), 'pi-lsp-'));

  cleanups.push(() => rm(path, { recursive: true, force: true }));

  return path;
};

// A server that answers each message with what its environment holds, framed as the real ones do.
const FAKE = `
  process.stdin.on('data', () => {
    const body = JSON.stringify({ env: Object.keys(process.env), token: process.env.SECRET_TOKEN });
    process.stdout.write('Content-Length: ' + Buffer.byteLength(body) + '\\r\\n\\r\\n' + body);
  });
`;

const fake = { command: [process.execPath, '-e', FAKE] };

const listen = (sessions: LspSessions, path: string) => {
  const messages: string[] = [];
  let ended = false;

  const id = sessions.open(path, fake, {
    message: (text) => messages.push(text),
    ended: () => {
      ended = true;
    },
  });

  return { id, messages, hasEnded: () => ended };
};

const isRunning = (pid: number) => {
  try {
    process.kill(pid, 0);

    return true;
  } catch {
    return false;
  }
};

const until = async (check: () => boolean) => {
  await eventually(check);
  expect(check()).toBe(true);
};

it('passes messages both ways, and keeps credentials from the server', async () => {
  process.env.SECRET_TOKEN = 'do-not-share';
  cleanups.push(() => {
    delete process.env.SECRET_TOKEN;
  });

  const sessions = opened();
  const { id, messages } = listen(sessions, await folder());

  expect(await sessions.write(id, '{}')).toBe(true);
  await until(() => messages.length === 1);
  expect(JSON.parse(messages[0] ?? '{}').token).toBeUndefined();
});

it('says when a server is gone, and refuses messages to it', async () => {
  const sessions = opened();
  const { id, hasEnded } = listen(sessions, await folder());

  sessions.close(id);
  expect(hasEnded()).toBe(true);
  expect(await sessions.write(id, '{}')).toBe(false);
  expect(sessions.size()).toBe(0);
});

it('hears about a server that exits on its own', async () => {
  const sessions = opened();
  const ended: string[] = [];

  sessions.open(
    await folder(),
    { command: [process.execPath, '-e', 'process.exit(0)'] },
    {
      message: () => {},
      ended: () => ended.push('gone'),
    },
  );

  await until(() => ended.length === 1);
  expect(sessions.size()).toBe(0);
});

it('makes room by ending the oldest', async () => {
  const sessions = opened(2);
  const path = await folder();
  const first = listen(sessions, path);
  const second = listen(sessions, path);
  const third = listen(sessions, path);

  expect(first.hasEnded()).toBe(true);
  expect(second.hasEnded()).toBe(false);
  expect(third.hasEnded()).toBe(false);
  expect(sessions.size()).toBe(2);
});

it('gets real type errors out of TypeScript’s own server', async () => {
  const server = await languageServer('typescript');

  expect(server).toBeDefined();

  if (!server) return;

  const path = await folder();

  await writeFile(
    join(path, 'tsconfig.json'),
    JSON.stringify({ compilerOptions: { strict: true } }),
  );

  const text = 'const n: string = 1;\n';

  await writeFile(join(path, 'app.ts'), text);

  const sessions = opened();
  const replies = new Map<number, { result?: { items?: { message: string }[] } }>();

  const id = sessions.open(path, server, {
    message: (reply) => {
      const parsed = JSON.parse(reply);

      // The server asks the client things too, and waits for an answer before it carries on.
      if (parsed.id !== undefined && parsed.method)
        sessions.write(id, JSON.stringify({ jsonrpc: '2.0', id: parsed.id, result: null }));
      else if (parsed.id !== undefined) replies.set(parsed.id, parsed);
    },
    ended: () => {},
  });

  const send = (message: object) =>
    sessions.write(id, JSON.stringify({ jsonrpc: '2.0', ...message }));

  const uri = `file://${path}/app.ts`;

  send({
    id: 1,
    method: 'initialize',
    params: { processId: null, rootUri: `file://${path}`, capabilities: {} },
  });
  await until(() => replies.has(1));
  send({ method: 'initialized', params: {} });
  send({
    method: 'textDocument/didOpen',
    params: { textDocument: { uri, languageId: 'typescript', version: 1, text } },
  });
  send({ id: 2, method: 'textDocument/diagnostic', params: { textDocument: { uri } } });
  await until(() => replies.has(2));

  expect(replies.get(2)?.result?.items?.[0]?.message).toContain('not assignable');
});

const quit = { command: [process.execPath, '-e', 'process.exit(1)'] };

it('says a server stopped by itself, which being closed or making room isn’t', async () => {
  const sessions = opened(1);
  const path = await folder();
  const heard: (boolean | undefined)[] = [];
  const listener = { message: () => {}, ended: (exited?: boolean) => void heard.push(exited) };

  sessions.open(path, quit, listener);
  await until(() => heard.length === 1);
  expect(heard).toEqual([true]);

  const running = sessions.open(path, fake, listener);

  sessions.close(running);
  sessions.open(path, fake, listener);
  sessions.open(path, fake, listener);
  expect(heard).toEqual([true, false, false]);
});

it('stops starting one that keeps dying, and doesn’t blame it for the others', async () => {
  const sessions = opened();
  const path = await folder();

  for (let times = 0; times < 3; times += 1) {
    let gone = false;

    sessions.open(path, quit, { message: () => {}, ended: () => (gone = true) });
    await until(() => gone);
  }

  expect(sessions.keepsStopping(path, quit)).toBe(true);
  expect(sessions.keepsStopping(path, fake)).toBe(false);
  expect(sessions.keepsStopping(await folder(), quit)).toBe(false);
});

it('ends a server that writes something other than the protocol, however much', async () => {
  const sessions = opened();
  const noise = `process.stdin.resume(); process.stdout.write(Buffer.alloc(64 * 1024 * 1024 + 1, 'x'));`;
  const ended = Promise.withResolvers<boolean | undefined>();
  const messages: string[] = [];

  sessions.open(
    await folder(),
    { command: [process.execPath, '-e', noise] },
    {
      message: (message) => messages.push(message),
      ended: ended.resolve,
    },
  );

  expect(await ended.promise).toBe(true);
  expect(messages).toEqual([]);
  expect(sessions.size()).toBe(0);
});

it('kills one that won’t stop when asked', async () => {
  const sessions = opened();
  const path = await folder();
  const pidFile = join(path, 'pid');
  const askedFile = join(path, 'asked');

  const stubborn = `process.on('SIGTERM', () => require('fs').writeFileSync(${JSON.stringify(askedFile)}, 'asked'));
    require('fs').writeFileSync(${JSON.stringify(pidFile)}, String(process.pid));
    setInterval(() => {}, 1000);`;

  const id = sessions.open(
    await folder(),
    { command: [process.execPath, '-e', stubborn] },
    { message: () => {}, ended: () => {} },
  );

  await until(() => existsSync(pidFile));

  const pid = Number(await Bun.file(pidFile).text());

  sessions.close(id);
  await until(() => existsSync(askedFile));
  expect(isRunning(pid)).toBe(true);
  await until(() => !isRunning(pid));
});

it('gives a heavy server the one place, leaving the light ones beside it', async () => {
  const sessions = opened();
  const path = await folder();

  const start = (server: { command: string[]; light?: boolean; provider?: 'copilot' }) => {
    let ended = false;

    sessions.open(path, server, {
      message: () => {},
      ended: () => {
        ended = true;
      },
    });

    return () => ended;
  };

  const light = { ...fake, light: true };
  const heavy = start(fake);
  const css = start(light);
  const json = start(light);
  const html = start(light);

  expect([heavy(), css(), json(), html()]).toEqual([false, false, false, false]);

  const secondHeavy = start(fake);

  expect([heavy(), css(), json(), html(), secondHeavy()]).toEqual([
    true,
    false,
    false,
    false,
    false,
  ]);

  start(light);
  expect([css(), json(), html(), secondHeavy()]).toEqual([true, false, false, false]);
  expect(sessions.size()).toBe(4);

  // Copilot runs beside both, and only another Copilot makes room.
  const copilot = { ...fake, provider: 'copilot' as const };
  const first = start(copilot);
  const second = start(copilot);

  expect([secondHeavy(), first(), second()]).toEqual([false, false, false]);
  start(copilot);
  expect([secondHeavy(), first(), second()]).toEqual([false, true, false]);
  expect(sessions.size()).toBe(6);
});

it('adds what a server needs to the safe environment', async () => {
  const sessions = opened();
  const messages: string[] = [];

  const script = `process.stdin.on('data', () => {
    const body = JSON.stringify({ home: process.env.CARGO_HOME, token: process.env.SECRET_TOKEN });
    process.stdout.write('Content-Length: ' + Buffer.byteLength(body) + '\\r\\n\\r\\n' + body);
  });`;

  process.env.SECRET_TOKEN = 'do-not-share';
  cleanups.push(() => {
    delete process.env.SECRET_TOKEN;
  });

  const id = sessions.open(
    await folder(),
    { command: [process.execPath, '-e', script], env: { CARGO_HOME: '/moved' } },
    { message: (text) => messages.push(text), ended: () => {} },
  );

  sessions.write(id, '{}');
  await until(() => messages.length === 1);
  expect(JSON.parse(messages[0] ?? '{}')).toEqual({ home: '/moved' });
});

it('refuses a failed pipe write and ends the session instead of reporting acceptance', async () => {
  const sessions = opened();
  const ready = Promise.withResolvers<void>();
  let ended = false;

  const script = `require('fs').closeSync(0);
    const body = '{}';
    process.stdout.write('Content-Length: 2\\r\\n\\r\\n' + body);
    setInterval(() => {}, 1000);`;

  const id = sessions.open(
    await folder(),
    { command: [process.execPath, '-e', script] },
    {
      message: () => ready.resolve(),
      ended: () => {
        ended = true;
      },
    },
  );

  await ready.promise;
  expect(await sessions.write(id, '{}')).toBe(false);
  expect(ended).toBe(true);
  expect(sessions.size()).toBe(0);
});

it('ends an idle session cleanly without marking it as crashed', async () => {
  const sessions = opened(undefined, 60);
  const path = await folder();
  const ended = Promise.withResolvers<boolean | undefined>();

  const id = sessions.open(path, fake, {
    message: () => {},
    ended: ended.resolve,
  });

  expect(await ended.promise).toBe(false);
  expect(sessions.size()).toBe(0);
  expect(sessions.keepsStopping(path, fake)).toBe(false);
  expect(await sessions.write(id, '{}')).toBe(false);
});

it('keeps an active session alive past the idle timeout while messages arrive', async () => {
  const sessions = opened(2, 180);
  const path = await folder();
  const idleEnded = Promise.withResolvers<boolean | undefined>();
  const activeEnded = Promise.withResolvers<boolean | undefined>();
  const activeMessages: string[] = [];
  let activeStopped = false;

  const activeId = sessions.open(path, fake, {
    message: (text) => activeMessages.push(text),
    ended: (exited) => {
      activeStopped = true;
      activeEnded.resolve(exited);
    },
  });

  sessions.open(path, fake, {
    message: () => {},
    ended: idleEnded.resolve,
  });

  const keepAlive = setInterval(() => {
    void sessions.write(activeId, '{}');
  }, 50);

  try {
    expect(await idleEnded.promise).toBe(false);
    expect(activeStopped).toBe(false);

    const before = activeMessages.length;

    expect(await sessions.write(activeId, '{}')).toBe(true);
    await until(() => activeMessages.length > before);
  } finally {
    clearInterval(keepAlive);
  }

  expect(await activeEnded.promise).toBe(false);
  expect(sessions.size()).toBe(0);
});

import { describe, expect, test } from 'bun:test';
import { appendFile, mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import {
  TERMINAL_CHAT_EVENTS,
  TerminalChatSnapshotSchema,
} from '@visor/shared/terminal/terminal-chat';
import type { TerminalChatSnapshot } from '@visor/shared/terminal/terminal-chat';

import { mountRoutes } from '~/lib/http/routes.fixture';
import { createRexBridge } from '~/server/rex/bridge';
import { rexFixture } from '~/server/rex/bridge.fixture';
import { createRexRoutes } from '~/server/rex/route';
import { createAgentLauncher } from '~/server/terminals/agents';
import { createTerminalRoutes } from '~/server/terminals/route';
import { parseLsofCwd, parseProcessTable } from '~/server/terminals/sessions';
import type { Terminals } from '~/server/terminals/sessions';

import { encodePathSegment } from './normalize';
import { assertSafeTranscriptFile, readBoundedTail } from './safe-fs';
import { createTerminalChatService } from './service';

const hooks = () => ({ streams: new Set<() => void>(), authorized: async () => true });

const agents = createAgentLauncher({
  projects: async () => ['/work/visor'],
  directoryOf: () => undefined,
  find: () => undefined,
});

const readSnapshots = async (
  response: Response,
  count: number,
  afterFirst?: () => Promise<void>,
  timeoutMs = 5000,
): Promise<TerminalChatSnapshot[]> => {
  const reader = response.body?.getReader();
  const snapshots: TerminalChatSnapshot[] = [];
  let buffer = '';
  let ranAfterFirst = false;

  const deadline = Date.now() + timeoutMs;

  const readChunk = async () => {
    const remaining = deadline - Date.now();

    if (remaining <= 0) {
      throw new Error(`Timed out waiting for ${count} terminal chat snapshot(s).`);
    }

    let timer: ReturnType<typeof setTimeout> | undefined;

    try {
      return await Promise.race([
        reader?.read(),
        new Promise<never>((_resolve, reject) => {
          timer = setTimeout(
            () => reject(new Error(`Timed out waiting for ${count} terminal chat snapshot(s).`)),
            remaining,
          );
        }),
      ]);
    } finally {
      if (timer) clearTimeout(timer);
    }
  };

  try {
    while (snapshots.length < count) {
      const chunk = await readChunk();

      if (!chunk || chunk.done) break;

      buffer += new TextDecoder().decode(chunk.value);

      for (let cut = buffer.indexOf('\n\n'); cut !== -1; cut = buffer.indexOf('\n\n')) {
        const frame = buffer.slice(0, cut);

        buffer = buffer.slice(cut + 2);

        const eventMatch = /^event:\s*(\S+)/m.exec(frame);
        const dataMatch = /^data:\s*(.+)$/m.exec(frame);

        if (eventMatch?.[1] === TERMINAL_CHAT_EVENTS.snapshot && dataMatch?.[1]) {
          snapshots.push(TerminalChatSnapshotSchema.parse(JSON.parse(dataMatch[1])));

          if (snapshots.length === 1 && !ranAfterFirst && afterFirst) {
            ranAfterFirst = true;
            await afterFirst();
          }
        }
      }
    }
  } finally {
    await reader?.cancel();
  }

  return snapshots;
};

describe('Rex & Terminals terminal chat routes', () => {
  test('reports chatHarness on Rex sessions, streams live Claude updates, and rejects traversal sessionId', async () => {
    const home = await mkdtemp(join(tmpdir(), 'visor-chat-e2e-'));
    const cwd = join(home, 'repo');

    await mkdir(cwd, { recursive: true });

    const projectDir = join(home, '.claude', 'projects', encodePathSegment(cwd));

    await mkdir(projectDir, { recursive: true });

    const transcript = join(projectDir, 'sess-live.jsonl');

    await writeFile(
      transcript,
      `${JSON.stringify({
        uuid: 'u1',
        type: 'user',
        cwd,
        message: { role: 'user', content: 'Check build' },
      })}\n${JSON.stringify({
        uuid: 'a1',
        type: 'assistant',
        message: {
          role: 'assistant',
          model: 'claude-sonnet-4-5',
          content: [{ type: 'tool_use', id: 'tu-1', name: 'Bash', input: { command: 'bun test' } }],
        },
      })}\n`,
    );

    try {
      await using rex = await rexFixture({
        processes: {
          'block:00000000-0000-4000-8000-000000000002': {
            cwd,
            name: 'node',
            argv0: 'node',
            script: '/usr/local/bin/claude',
          },
          'block:00000000-0000-4000-8000-000000000004': {
            cwd,
            argv0: '-zsh',
          },
        },
      });

      const chatService = createTerminalChatService({
        home: () => home,
        openFiles: async () => [],
        debounceMs: 20,
        pollMs: 80,
      });

      const app = mountRoutes(
        '/api',
        createRexRoutes(
          createRexBridge(rex.socket),
          hooks,
          agents,
          chatService,
          async () => false,
          () => [],
        ),
      );

      const sessionsRes = await app.request('/api/rex/sessions');

      const sessionsJson = (await sessionsRes.json()) as {
        sessions: { windows: { panes: { id: string; chatHarness: string | null }[] }[] }[];
      };

      const panes = sessionsJson.sessions.flatMap((s) => s.windows.flatMap((w) => w.panes));

      expect(panes.find((p) => p.id === rex.block)?.chatHarness).toBe('claude');
      expect(panes.find((p) => p.id === rex.beside)?.chatHarness).toBeNull();

      const bad = await app.request(
        `/api/rex/blocks/${rex.session}/${rex.block}/chat/events?sessionId=../../etc/passwd`,
      );

      expect(bad.status).toBe(400);

      const streamRes = await app.request(
        `/api/rex/blocks/${rex.session}/${rex.block}/chat/events`,
      );

      expect(streamRes.status).toBe(200);

      const snapshots = await readSnapshots(streamRes, 2, async () => {
        await appendFile(
          transcript,
          `${JSON.stringify({
            uuid: 'u2',
            type: 'user',
            cwd,
            message: {
              role: 'user',
              content: [{ type: 'tool_result', tool_use_id: 'tu-1', content: 'ok' }],
            },
          })}\n${JSON.stringify({
            uuid: 'a2',
            type: 'assistant',
            message: { role: 'assistant', content: [{ type: 'text', text: 'Build passed.' }] },
          })}\n`,
        );
      });

      expect(snapshots[0]?.harness).toBe('claude');
      expect(snapshots[0]?.state).toBe('ready');
      expect(snapshots[0]?.tools).toEqual([
        { id: 'tu-1', name: 'bash', arguments: '{"command":"bun test"}', output: '' },
      ]);
      expect(snapshots[1]?.tools).toEqual([]);
      expect(snapshots[1]?.messages.at(-1)).toEqual({
        id: 'a2:text:0',
        role: 'assistant',
        text: 'Build passed.',
      });
    } finally {
      await rm(home, { recursive: true, force: true });
    }
  });

  test("answers a blocked pane with the prompt id its chat view shows, and not another's", async () => {
    const home = await mkdtemp(join(tmpdir(), 'visor-chat-prompt-'));
    const cwd = join(home, 'repo');
    const projectDir = join(home, '.claude', 'projects', encodePathSegment(cwd));

    await mkdir(projectDir, { recursive: true });
    await writeFile(
      join(projectDir, 'sess-blocked.jsonl'),
      `${JSON.stringify({
        uuid: 'a1',
        type: 'assistant',
        cwd,
        message: {
          role: 'assistant',
          model: 'claude-sonnet-4-5',
          content: [{ type: 'tool_use', id: 'tu-9', name: 'Bash', input: { command: 'git push' } }],
        },
      })}\n`,
    );

    try {
      await using rex = await rexFixture({
        processes: {
          'block:00000000-0000-4000-8000-000000000002': {
            cwd,
            name: 'node',
            argv0: 'node',
            script: '/usr/local/bin/claude',
          },
        },
      });

      const app = mountRoutes(
        '/api',
        createRexRoutes(
          createRexBridge(rex.socket),
          hooks,
          agents,
          createTerminalChatService({ home: () => home, openFiles: async () => [], pollMs: 80 }),
          async () => false,
          () => [],
        ),
      );

      rex.report(rex.block, [{ state: 'blocked' }]);

      const stream = await app.request(`/api/rex/blocks/${rex.session}/${rex.block}/chat/events`);
      const [snapshot] = await readSnapshots(stream, 1);

      expect(snapshot?.status).toBe('blocked');
      expect(snapshot?.promptId).toMatch(/^[0-9a-f]{16}$/);

      const respond = (promptId: string) =>
        app.request(`/api/rex/blocks/${rex.session}/${rex.block}/respond`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ kind: 'allow', promptId }),
        });

      expect(await (await respond('0123456789abcdef')).json()).toEqual({ ok: false, stale: true });
      expect(rex.written).toEqual([]);
      expect(await (await respond(snapshot?.promptId ?? '')).json()).toEqual({ ok: true });
      expect(rex.written).toEqual(['\r']);
    } finally {
      await rm(home, { recursive: true, force: true });
    }
  });

  test("streams a subagent's transcript, only to read, to the chat that asks for its agent", async () => {
    const home = await mkdtemp(join(tmpdir(), 'visor-chat-agents-'));
    const cwd = join(home, 'repo');
    const projectDir = join(home, '.claude', 'projects', encodePathSegment(cwd));
    const agentsDir = join(projectDir, 'sess-main', 'subagents');
    const line = (entry: object) => `${JSON.stringify(entry)}\n`;

    await mkdir(agentsDir, { recursive: true });
    await writeFile(
      join(projectDir, 'sess-main.jsonl'),
      line({ uuid: 'u1', type: 'user', cwd, message: { role: 'user', content: 'Fix the routes' } }),
    );
    await writeFile(
      join(agentsDir, 'agent-a1.jsonl'),
      line({
        uuid: 's1',
        type: 'user',
        isSidechain: true,
        agentId: 'a1',
        message: { role: 'user', content: 'Find the routes' },
      }) +
        line({
          uuid: 's2',
          type: 'assistant',
          isSidechain: true,
          agentId: 'a1',
          message: { role: 'assistant', content: [{ type: 'text', text: 'They live in server.' }] },
        }),
    );
    await writeFile(
      join(agentsDir, 'agent-a1.meta.json'),
      JSON.stringify({ agentType: 'Explore', description: 'Find the routes' }),
    );

    try {
      await using rex = await rexFixture({
        processes: {
          'block:00000000-0000-4000-8000-000000000002': {
            cwd,
            name: 'node',
            argv0: 'node',
            script: '/usr/local/bin/claude',
          },
        },
      });

      const app = mountRoutes(
        '/api',
        createRexRoutes(
          createRexBridge(rex.socket),
          hooks,
          agents,
          createTerminalChatService({ home: () => home, openFiles: async () => [], pollMs: 80 }),
          async () => false,
          () => [],
        ),
      );

      const chat = async (query: string) => {
        const stream = await app.request(
          `/api/rex/blocks/${rex.session}/${rex.block}/chat/events${query}`,
        );

        return (await readSnapshots(stream, 1))[0];
      };

      rex.report(rex.block, [{ state: 'blocked' }]);

      const main = await chat('');

      expect(main?.agentId).toBeNull();
      expect(main?.status).toBe('blocked');
      expect(main?.agents).toEqual([
        {
          id: 'a1',
          name: 'Explore',
          description: 'Find the routes',
          state: 'running',
        },
      ]);

      const agent = await chat('?agentId=a1');

      expect(agent).toMatchObject({ sessionId: 'sess-main', agentId: 'a1', status: 'working' });
      expect(agent?.promptId).toBeUndefined();
      expect(agent?.messages.map(({ text }) => text)).toEqual([
        'Find the routes',
        'They live in server.',
      ]);

      expect((await chat('?agentId=gone'))?.agentId).toBeNull();
      expect(
        (await app.request(`/api/rex/blocks/${rex.session}/${rex.block}/chat/events?agentId=..`))
          .status,
      ).toBe(400);
    } finally {
      await rm(home, { recursive: true, force: true });
    }
  });

  test('exposes /api/terminals/:id/chat/events for Web login shells', async () => {
    const home = await mkdtemp(join(tmpdir(), 'visor-term-chat-'));
    const cwd = join(home, 'proj');

    await mkdir(cwd, { recursive: true });

    const piDir = join(
      home,
      '.pi',
      'agent',
      'sessions',
      `--${encodePathSegment(cwd).replace(/^-/, '')}--`,
    );

    await mkdir(piDir, { recursive: true });
    await writeFile(
      join(piDir, 'session-1.jsonl'),
      `${JSON.stringify({ type: 'session', id: 'pi-web-1', cwd })}\n${JSON.stringify({
        type: 'message',
        id: 'm1',
        parentId: null,
        message: { role: 'user', content: 'Hello from web terminal' },
      })}\n`,
    );

    try {
      const terminals: Terminals = {
        open: (_id, directory) => directory,
        subscribe: () => () => {},
        close: () => {},
        folder: (id) => (id === 'home' ? home : undefined),
        foreground: async (id) => (id === 'home' ? { pid: 501, program: 'pi', cwd } : undefined),
        watchHarnesses: () => () => {},
        replay: () => '',
        write: () => {},
        resize: () => {},
        closeAll: () => {},
      };

      const chatService = createTerminalChatService({
        home: () => home,
        openFiles: async () => [],
        debounceMs: 20,
        pollMs: 80,
      });

      const app = mountRoutes(
        '/api',
        createTerminalRoutes(
          {
            code: { terminalDirectory: async () => undefined },
            conversations: { workingDirectory: async () => home },
            agents,
          },
          terminals,
          hooks,
          chatService,
          async () => false,
        ),
      );

      const bad = await app.request('/api/terminals/home/chat/events?sessionId=../../etc/passwd');
      const badAgent = await app.request('/api/terminals/home/chat/events?agentId=../a1');

      expect(bad.status).toBe(400);
      expect(badAgent.status).toBe(400);

      const streamRes = await app.request('/api/terminals/home/chat/events');
      const snapshots = await readSnapshots(streamRes, 1);

      expect(snapshots[0]?.harness).toBe('pi');
      expect(snapshots[0]?.sessionId).toBe('pi-web-1');
      expect(snapshots[0]?.messages).toEqual([
        { id: 'm1', role: 'user', text: 'Hello from web terminal' },
      ]);
    } finally {
      await rm(home, { recursive: true, force: true });
    }
  });
});

describe('terminal chat send now', () => {
  test("has a Web login shell's Claude Code take what the chat queued now", async () => {
    const home = await mkdtemp(join(tmpdir(), 'visor-term-send-now-'));
    const cwd = join(home, 'proj');
    const projectDir = join(home, '.claude', 'projects', encodePathSegment(cwd));
    const written: string[] = [];

    await mkdir(projectDir, { recursive: true });
    await writeFile(
      join(projectDir, 'sess-1.jsonl'),
      `${JSON.stringify({ uuid: 'u1', type: 'user', cwd, message: { role: 'user', content: 'Check build' } })}\n`,
    );

    try {
      const terminals: Terminals = {
        open: (_id, directory) => directory,
        subscribe: () => () => {},
        close: () => {},
        folder: (id) => (id === 'home' ? home : undefined),
        foreground: async (id) =>
          id === 'home' ? { pid: 501, program: 'claude', cwd } : undefined,
        watchHarnesses: () => () => {},
        replay: () => '',
        write: (_id, data) => written.push(data),
        resize: () => {},
        closeAll: () => {},
      };

      const app = mountRoutes(
        '/api',
        createTerminalRoutes(
          {
            code: { terminalDirectory: async () => undefined },
            conversations: { workingDirectory: async () => home },
            agents,
          },
          terminals,
          hooks,
          createTerminalChatService({ home: () => home, openFiles: async () => [], pollMs: 80 }),
          async () => false,
        ),
      );

      const post = (path: string, body?: object) =>
        app.request(`/api/terminals/home/${path}`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          ...(body ? { body: JSON.stringify(body) } : {}),
        });

      const stream = await app.request('/api/terminals/home/chat/events');

      const snapshots = await readSnapshots(stream, 2, async () => {
        await post('keys', {
          steps: [{ kind: 'key', key: 'enter' }],
          message: { text: 'Also deploy', images: 0 },
        });
        written.length = 0;
        await post('chat/send-now');
      });

      expect(snapshots.at(-1)?.canSendNow).toBe(true);
      expect(written).toEqual(['\u0018', '\u0013']);
    } finally {
      await rm(home, { recursive: true, force: true });
    }
  });
});

describe('safe-fs and process table helpers', () => {
  test('rejects symlinks and outside paths and aligns bounded tail to line boundary', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'visor-safe-fs-'));

    try {
      const root = join(dir, 'root');
      const outside = join(dir, 'outside.jsonl');

      await mkdir(root, { recursive: true });
      await writeFile(outside, '{"a":1}\n');

      const link = join(root, 'link.jsonl');

      await symlink(outside, link);

      await expect(assertSafeTranscriptFile(root, link)).rejects.toThrow();
      await expect(assertSafeTranscriptFile(root, outside)).rejects.toThrow();

      const big = join(root, 'big.jsonl');

      await writeFile(big, '{"line":1}\n{"line":2}\n{"line":3}\n');

      const tail = await readBoundedTail(big, 22);

      expect(tail.truncated).toBe(true);
      expect(tail.text).toBe('{"line":3}\n');
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  test('parseProcessTable detects harness children including node-launched CLIs', () => {
    const table = [
      '  100     1 -zsh       -zsh',
      '  101   100 node       node /opt/homebrew/bin/claude --resume',
      '  200     1 -zsh       -zsh',
      '  201   200 vim        vim README.md',
    ].join('\n');

    expect(parseProcessTable(table, 100)).toEqual({ pid: 101, program: 'claude' });
    expect(parseProcessTable(table, 200)).toEqual({ pid: 201, program: 'vim' });
    expect(parseLsofCwd('p1539\nfcwd\nn/work/project\n')).toBe('/work/project');
    expect(parseLsofCwd('p1539\nfcwd\n')).toBeUndefined();
  });
});

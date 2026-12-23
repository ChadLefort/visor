import { describe, expect, test } from 'bun:test';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { piAdapter } from './adapters/pi';
import type { TranscriptAdapter, TranscriptCandidate } from './adapters/types';
import { createSessionMatcher, parseLsofPaths, stripAnsiForMatch } from './match';

const LAUNCHED = 'Tue Nov 14 22:15:00 2023';
const startedAtMs = Date.parse(LAUNCHED);
const launchedWith = (args: string) => async () => `${LAUNCHED} ${args}`;

const nothing = () => ({ messages: [], tools: [], hasEarlier: false });

const makeAdapter = (candidates: () => TranscriptCandidate[]): TranscriptAdapter => ({
  harness: 'claude',
  rootDir: (home) => `${home}/.claude/projects`,
  discover: async () => candidates(),
  parse: nothing,
  open: () => ({ add: () => {}, parse: nothing }),
});

describe('createSessionMatcher', () => {
  const NEW: TranscriptCandidate = {
    id: 'sess-new',
    filePath: '/tmp/home/.claude/projects/p/sess-new.jsonl',
    updatedAt: 200,
  };

  const OLD: TranscriptCandidate = {
    id: 'sess-old',
    filePath: '/tmp/home/.claude/projects/p/sess-old.jsonl',
    updatedAt: 100,
  };

  test('keeps a pane bound while any of its viewers is still open', async () => {
    const matcher = createSessionMatcher({ openFiles: async () => [] });
    const adapter = makeAdapter(() => [NEW, OLD]);
    const pane = { paneKey: 'pane-1', adapter, home: '/tmp/home' };

    matcher.retain('pane-1');
    matcher.retain('pane-1');
    await matcher.resolve({ ...pane, requestedSessionId: 'sess-old' });
    matcher.release('pane-1');

    expect((await matcher.resolve(pane)).selected?.id).toBe('sess-old');

    matcher.release('pane-1');

    expect((await matcher.resolve(pane)).selected?.id).toBe('sess-new');
  });

  test('a peek reads a binding but never claims a session', async () => {
    const matcher = createSessionMatcher({ openFiles: async () => [] });
    const adapter = makeAdapter(() => [NEW, OLD]);

    const peeked = await matcher.resolve({
      paneKey: 'pane-1',
      adapter,
      home: '/tmp/home',
      claim: false,
    });

    expect(peeked.selected?.id).toBe('sess-new');

    const other = await matcher.resolve({ paneKey: 'pane-2', adapter, home: '/tmp/home' });

    expect(other.selected?.id).toBe('sess-new');

    const bound = await matcher.resolve({
      paneKey: 'pane-2',
      adapter,
      home: '/tmp/home',
      claim: false,
    });

    expect(bound.selected?.id).toBe('sess-new');
  });

  test('returns waiting when no candidates exist', async () => {
    const matcher = createSessionMatcher({ openFiles: async () => [] });

    const result = await matcher.resolve({
      paneKey: 'pane-1',
      adapter: makeAdapter(() => []),
      cwd: '/work/visor',
      home: '/tmp/home',
    });

    expect(result).toEqual({ state: 'waiting', candidates: [] });
  });

  test('resolves by explicit sessionId, PID open file, sticky binding, and avoids cross-pane collisions', async () => {
    const c1: TranscriptCandidate = {
      id: 'sess-new',
      filePath: '/tmp/home/.claude/projects/p/sess-new.jsonl',
      updatedAt: 200,
    };

    const c2: TranscriptCandidate = {
      id: 'sess-old',
      filePath: '/tmp/home/.claude/projects/p/sess-old.jsonl',
      updatedAt: 100,
    };

    const matcher = createSessionMatcher({
      openFiles: async (pid) => (pid === 42 ? [c2.filePath] : []),
    });

    const adapter = makeAdapter(() => [c1, c2]);

    const first = await matcher.resolve({
      paneKey: 'pane-1',
      adapter,
      home: '/tmp/home',
    });

    expect(first.state).toBe('ambiguous');
    expect(first.selected?.id).toBe('sess-new');

    const second = await matcher.resolve({
      paneKey: 'pane-2',
      adapter,
      home: '/tmp/home',
    });

    expect(second.state).toBe('ready');
    expect(second.selected?.id).toBe('sess-old');

    const sticky = await matcher.resolve({
      paneKey: 'pane-1',
      adapter,
      home: '/tmp/home',
    });

    expect(sticky.state).toBe('ready');
    expect(sticky.selected?.id).toBe('sess-new');

    const switched = await matcher.resolve({
      paneKey: 'pane-1',
      adapter,
      home: '/tmp/home',
      requestedSessionId: 'sess-old',
    });

    expect(switched.state).toBe('ready');
    expect(switched.selected?.id).toBe('sess-old');

    matcher.release('pane-3');

    const byPid = await matcher.resolve({
      paneKey: 'pane-3',
      adapter,
      home: '/tmp/home',
      pid: 42,
    });

    expect(byPid.state).toBe('ready');
    expect(byPid.selected?.id).toBe('sess-old');
  });

  test('parseLsofPaths confines paths strictly to adapter root', () => {
    const out = [
      'p1234',
      'f5',
      'n/tmp/home/.claude/projects/p/a.jsonl',
      'f6',
      'n/etc/passwd',
      'f7',
      'n/tmp/home/.claude/projects/../secret.jsonl',
    ].join('\n');

    expect(parseLsofPaths(out, '/tmp/home/.claude/projects')).toEqual([
      '/tmp/home/.claude/projects/p/a.jsonl',
    ]);
  });

  test('waits in an empty state for a newly launched agent until it creates its own transcript', async () => {
    const oldSession: TranscriptCandidate = {
      id: 'sess-previous',
      filePath: '/tmp/home/.claude/projects/p/sess-previous.jsonl',
      createdAt: startedAtMs - 600_000,
      updatedAt: startedAtMs + 2000,
    };

    const newSession: TranscriptCandidate = {
      id: 'sess-fresh',
      filePath: '/tmp/home/.claude/projects/p/sess-fresh.jsonl',
      createdAt: startedAtMs + 4000,
      updatedAt: startedAtMs + 4000,
    };

    let files: TranscriptCandidate[] = [oldSession];

    const matcher = createSessionMatcher({
      openFiles: async () => [],
      processLaunch: async (pid) =>
        pid === 99
          ? `${LAUNCHED} /opt/bin/claude`
          : pid === 100
            ? `${LAUNCHED} claude --resume abc`
            : pid === 101
              ? `${LAUNCHED} pi --session abc`
              : undefined,
    });

    const adapter = makeAdapter(() => files);

    const waiting = await matcher.resolve({
      paneKey: 'pane-new',
      adapter,
      home: '/tmp/home',
      pid: 99,
    });

    expect(waiting.state).toBe('waiting');
    expect(waiting.selected).toBeUndefined();

    const session = await matcher.resolve({
      paneKey: 'pane-session',
      adapter,
      home: '/tmp/home',
      pid: 101,
      claim: false,
    });

    expect(session.selected?.id).toBe('sess-previous');

    files = [newSession, oldSession];

    const attached = await matcher.resolve({
      paneKey: 'pane-new',
      adapter,
      home: '/tmp/home',
      pid: 99,
    });

    expect(attached.state).toBe('ready');
    expect(attached.selected?.id).toBe('sess-fresh');

    const resumed = await matcher.resolve({
      paneKey: 'pane-resumed',
      adapter,
      home: '/tmp/home',
      pid: 100,
    });

    expect(resumed.state).toBe('ready');
    expect(resumed.selected?.id).toBe('sess-previous');
  });

  test('attaches to an interactively resumed session once it receives new writes while waiting', async () => {
    let files: TranscriptCandidate[] = [
      {
        id: 'sess-existing',
        filePath: '/tmp/home/.pi/agent/sessions/p/sess-existing.jsonl',
        createdAt: startedAtMs - 86_400_000,
        updatedAt: startedAtMs - 60_000,
      },
    ];

    const matcher = createSessionMatcher({
      openFiles: async () => [],
      processLaunch: launchedWith('pi'),
    });

    const adapter = makeAdapter(() => files);

    const waiting = await matcher.resolve({
      paneKey: 'pane-pi',
      adapter,
      home: '/tmp/home',
      pid: 200,
    });

    expect(waiting.state).toBe('waiting');
    expect(waiting.candidates).toHaveLength(1);

    files = [{ ...files[0], updatedAt: startedAtMs + 10_000 }];

    const attached = await matcher.resolve({
      paneKey: 'pane-pi',
      adapter,
      home: '/tmp/home',
      pid: 200,
    });

    expect(attached.state).toBe('ready');
    expect(attached.selected?.id).toBe('sess-existing');
  });

  test('follows the session its agent process names, never a busy one beside it', async () => {
    const busy: TranscriptCandidate = {
      id: 'sess-busy',
      filePath: '/tmp/home/.claude/projects/p/sess-busy.jsonl',
      createdAt: startedAtMs - 600_000,
      updatedAt: startedAtMs + 1000,
    };

    const fresh: TranscriptCandidate = {
      id: 'sess-fresh',
      filePath: '/tmp/home/.claude/projects/p/sess-fresh.jsonl',
      createdAt: startedAtMs + 4000,
      updatedAt: startedAtMs + 4000,
    };

    let files = [busy];
    let named = 'sess-fresh';

    const matcher = createSessionMatcher({
      openFiles: async () => [],
      processLaunch: launchedWith('pi'),
    });

    const adapter: TranscriptAdapter = {
      ...makeAdapter(() => files),
      processSession: async (pid) => (pid === 300 ? named : undefined),
    };

    const pane = { paneKey: 'pane-claude', adapter, home: '/tmp/home', pid: 300 };

    expect((await matcher.resolve(pane)).state).toBe('waiting');

    files = [{ ...busy, updatedAt: startedAtMs + 2000 }];

    const stillWaiting = await matcher.resolve(pane);

    expect(stillWaiting.state).toBe('waiting');
    expect(stillWaiting.candidates).toHaveLength(1);

    files = [fresh, busy];

    expect((await matcher.resolve(pane)).selected?.id).toBe('sess-fresh');

    named = 'sess-busy';

    expect((await matcher.resolve(pane)).selected?.id).toBe('sess-busy');
  });

  test('shows the session picked until the agent has been in it and left it', async () => {
    const session = (id: string): TranscriptCandidate => ({
      id,
      filePath: `/tmp/home/.claude/projects/p/${id}.jsonl`,
      updatedAt: startedAtMs,
    });

    let named = 'sess-first';
    const matcher = createSessionMatcher({ openFiles: async () => [] });

    const pane = {
      paneKey: 'pane-claude',
      adapter: {
        ...makeAdapter(() => ['sess-first', 'sess-picked', 'sess-next'].map(session)),
        processSession: async () => named,
      },
      home: '/tmp/home',
      pid: 300,
      requestedSessionId: 'sess-picked',
    };

    const selected = async () => (await matcher.resolve(pane)).selected?.id;

    expect(await selected()).toBe('sess-picked');
    named = 'sess-picked';
    expect(await selected()).toBe('sess-picked');
    named = 'sess-next';
    expect(await selected()).toBe('sess-next');
  });

  test('keeps a pane waiting when its process confirms no active session, even while another writes or starts', async () => {
    const busy: TranscriptCandidate = {
      id: 'sess-busy',
      filePath: '/tmp/home/.gemini/antigravity-cli/brain/sess-busy/transcript.jsonl',
      createdAt: startedAtMs - 600_000,
      updatedAt: startedAtMs,
    };

    const siblingFresh: TranscriptCandidate = {
      id: 'sess-sibling',
      filePath: '/tmp/home/.gemini/antigravity-cli/brain/sess-sibling/transcript.jsonl',
      createdAt: startedAtMs + 3000,
      updatedAt: startedAtMs + 3000,
    };

    let files: TranscriptCandidate[] = [busy];
    let session: string | null | undefined = null;

    const matcher = createSessionMatcher({
      openFiles: async () => [],
      processLaunch: launchedWith('pi'),
    });

    const adapter: TranscriptAdapter = {
      ...makeAdapter(() => files),
      processSession: async (pid) => (pid === 400 ? session : undefined),
    };

    const pane = { paneKey: 'pane-agy-new', adapter, home: '/tmp/home', pid: 400 };

    expect((await matcher.resolve(pane)).state).toBe('waiting');

    files = [{ ...busy, updatedAt: startedAtMs + 2000 }];
    expect((await matcher.resolve(pane)).state).toBe('waiting');

    files = [siblingFresh, ...files];
    expect((await matcher.resolve(pane)).state).toBe('waiting');

    const own: TranscriptCandidate = {
      id: 'sess-own',
      filePath: '/tmp/home/.gemini/antigravity-cli/brain/sess-own/transcript.jsonl',
      createdAt: startedAtMs + 5000,
      updatedAt: startedAtMs + 5000,
    };

    session = 'sess-own';
    expect((await matcher.resolve(pane)).state).toBe('waiting');

    files = [own, ...files];

    const attached = await matcher.resolve(pane);

    expect(attached.state).toBe('ready');
    expect(attached.selected?.id).toBe('sess-own');

    session = null;
    expect((await matcher.resolve(pane)).state).toBe('waiting');
  });

  test('prefers rendered screen content over a busier sibling when multiple eligible transcripts exist', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'visor-match-multi-'));

    try {
      const idlePath = join(dir, 'idle.jsonl');
      const runningPath = join(dir, 'running.jsonl');

      await writeFile(
        idlePath,
        `${JSON.stringify({ type: 'session', id: 'sess-idle', cwd: '/work/project' })}\n${JSON.stringify(
          {
            type: 'message',
            id: 'm1',
            message: {
              role: 'assistant',
              content: [
                { type: 'text', text: 'Deployed the status bar top strip cleanly to cake.' },
              ],
            },
          },
        )}\n`,
      );

      await writeFile(
        runningPath,
        `${JSON.stringify({ type: 'session', id: 'sess-running', cwd: '/work/project' })}\n${JSON.stringify(
          {
            type: 'message',
            id: 'm2',
            message: {
              role: 'assistant',
              content: [{ type: 'text', text: 'Streaming background artifact parser output now.' }],
            },
          },
        )}\n`,
      );

      const candidates: TranscriptCandidate[] = [
        {
          id: 'sess-running',
          filePath: runningPath,
          createdAt: startedAtMs + 20_000,
          updatedAt: startedAtMs + 90_000,
        },
        {
          id: 'sess-idle',
          filePath: idlePath,
          createdAt: startedAtMs + 1000,
          updatedAt: startedAtMs + 5000,
        },
      ];

      const adapter: TranscriptAdapter = {
        ...piAdapter,
        discover: async () => candidates,
      };

      const matcher = createSessionMatcher({
        openFiles: async () => [],
        processLaunch: launchedWith('pi'),
      });

      const resolved = await matcher.resolve({
        paneKey: 'pane-idle',
        adapter,
        home: dir,
        pid: 500,
        readScreen: () => 'Deployed the status bar top strip cleanly to cake.\r\n> ',
      });

      expect(resolved.state).toBe('ready');
      expect(resolved.selected?.id).toBe('sess-idle');
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  test('prefers rendered screen content over background transcript writes while waiting', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'visor-match-waiting-'));

    try {
      const busyPath = join(dir, 'busy.jsonl');
      const resumedPath = join(dir, 'resumed.jsonl');

      await writeFile(
        busyPath,
        `${JSON.stringify({ type: 'session', id: 'sess-busy', cwd: '/work/project' })}\n${JSON.stringify(
          {
            type: 'message',
            id: 'm1',
            message: {
              role: 'assistant',
              content: [
                { type: 'text', text: 'Working through unrelated background build checks.' },
              ],
            },
          },
        )}\n`,
      );

      await writeFile(
        resumedPath,
        `${JSON.stringify({ type: 'session', id: 'sess-resumed', cwd: '/work/project' })}\n${JSON.stringify(
          {
            type: 'message',
            id: 'm2',
            message: {
              role: 'assistant',
              content: [
                { type: 'text', text: 'Reopened the permissions single divider thread here.' },
              ],
            },
          },
        )}\n`,
      );

      let candidates: TranscriptCandidate[] = [
        {
          id: 'sess-busy',
          filePath: busyPath,
          createdAt: startedAtMs - 100_000,
          updatedAt: startedAtMs - 10_000,
        },
        {
          id: 'sess-resumed',
          filePath: resumedPath,
          createdAt: startedAtMs - 200_000,
          updatedAt: startedAtMs - 50_000,
        },
      ];

      let screen = 'Welcome to Pi\r\n> ';

      const adapter: TranscriptAdapter = {
        ...piAdapter,
        discover: async () => candidates,
      };

      const matcher = createSessionMatcher({
        openFiles: async () => [],
        processLaunch: launchedWith('pi'),
      });

      const pane = {
        paneKey: 'pane-resuming',
        adapter,
        home: dir,
        pid: 501,
        readScreen: () => screen,
      };

      expect((await matcher.resolve(pane)).state).toBe('waiting');

      candidates = [{ ...candidates[0], updatedAt: startedAtMs + 5000 }, candidates[1]];
      screen = 'Reopened the permissions single divider thread here.\r\n> ';

      const resolved = await matcher.resolve(pane);

      expect(resolved.state).toBe('ready');
      expect(resolved.selected?.id).toBe('sess-resumed');
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  test('matches an interactively resumed session from rendered terminal screen content', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'visor-match-screen-'));

    try {
      const otherPath = join(dir, 'other.jsonl');
      const resumedPath = join(dir, 'resumed.jsonl');

      await writeFile(
        otherPath,
        `${JSON.stringify({ type: 'session', id: 'sess-other', cwd: '/work/project' })}\n${JSON.stringify(
          {
            type: 'message',
            id: 'm1',
            message: {
              role: 'assistant',
              content: [{ type: 'text', text: 'Updated your email filters in Gmail cleanly.' }],
            },
          },
        )}\n`,
      );

      await writeFile(
        resumedPath,
        `${JSON.stringify({ type: 'session', id: 'sess-resumed', cwd: '/work/project' })}\n${JSON.stringify(
          {
            type: 'message',
            id: 'm2',
            message: {
              role: 'assistant',
              content: [
                {
                  type: 'text',
                  text: 'Committed and pushed to `origin/master`.\n\n**`adfced3d`**: Make Claude dotfiles portable and easy to restore',
                },
              ],
            },
          },
        )}\n`,
      );

      const candidates: TranscriptCandidate[] = [
        {
          id: 'sess-other',
          filePath: otherPath,
          createdAt: startedAtMs - 100_000,
          updatedAt: startedAtMs - 50_000,
        },
        {
          id: 'sess-resumed',
          filePath: resumedPath,
          createdAt: startedAtMs - 200_000,
          updatedAt: startedAtMs - 100_000,
        },
      ];

      const adapter: TranscriptAdapter = {
        ...piAdapter,
        discover: async () => candidates,
      };

      const matcher = createSessionMatcher({
        openFiles: async () => [],
        processLaunch: launchedWith('pi'),
      });

      const blank = await matcher.resolve({
        paneKey: 'pane-blank',
        adapter,
        home: dir,
        pid: 300,
        readScreen: () => '\u001b[2J\u001b[HWelcome to Pi\r\n> ',
      });

      expect(blank.state).toBe('waiting');
      expect(blank.selected).toBeUndefined();

      const matched = await matcher.resolve({
        paneKey: 'pane-resumed',
        adapter,
        home: dir,
        pid: 301,
        readScreen: () =>
          '\u001b[32mCommitted and pushed to \u001b[34morigin/master\u001b[0m.\r\n\u001b[1madfced3d\u001b[0m: Make Claude dotfiles portable and easy to restore\r\n',
      });

      expect(matched.state).toBe('ready');
      expect(matched.selected?.id).toBe('sess-resumed');
      expect(stripAnsiForMatch('\u001b[32mHello\u001b[0m\u001b[1;1Hworld')).toBe('Hello world');
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});

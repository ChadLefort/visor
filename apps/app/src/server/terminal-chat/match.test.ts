import { describe, expect, test } from 'bun:test';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { piAdapter } from './adapters/pi';
import type { TranscriptAdapter, TranscriptCandidate } from './adapters/types';
import {
  createSessionMatcher,
  extractScreenSnippets,
  parseLsofPaths,
  parsePsLaunchOutput,
  stripAnsiForMatch,
} from './match';

const makeAdapter = (candidates: () => TranscriptCandidate[]): TranscriptAdapter => ({
  harness: 'claude',
  rootDir: (home) => `${home}/.claude/projects`,
  discover: async () => candidates(),
  parse: () => ({ messages: [], tools: [], hasEarlier: false }),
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
    const startedAtMs = 1_700_000_100_000;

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
          ? { startedAtMs, resumed: false }
          : pid === 100
            ? { startedAtMs, resumed: true }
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
    const startedAtMs = 1_700_000_100_000;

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
      processLaunch: async () => ({ startedAtMs, resumed: false }),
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

    files = [{ ...files[0]!, updatedAt: startedAtMs + 10_000 }];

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
    const startedAtMs = 1_700_000_100_000;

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
      processLaunch: async () => ({ startedAtMs, resumed: false }),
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

  test('matches an interactively resumed session from rendered terminal screen content', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'visor-match-screen-'));

    try {
      const startedAtMs = 1_700_000_100_000;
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
        processLaunch: async () => ({ startedAtMs, resumed: false }),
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
      expect(extractScreenSnippets('**`adfced3d`**: Make Claude dotfiles portable')).toEqual([
        'adfced3d: Make Claude dotfiles portable',
      ]);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  test('parsePsLaunchOutput parses start time and detects resume flags', () => {
    const fresh = parsePsLaunchOutput('Thu Nov 26 11:40:00 2026 /opt/bin/agy');
    const resumed = parsePsLaunchOutput('Thu Nov 26 11:40:00 2026 claude --resume abc');
    const piSession = parsePsLaunchOutput('Thu Nov 26 11:40:00 2026 pi --session abc');

    expect(fresh?.startedAtMs).toBe(Date.parse('Thu Nov 26 11:40:00 2026'));
    expect(fresh?.resumed).toBe(false);
    expect(resumed?.resumed).toBe(true);
    expect(piSession?.resumed).toBe(true);
  });
});

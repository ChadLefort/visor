import { describe, expect, test } from 'bun:test';

import type { TranscriptAdapter, TranscriptCandidate } from './adapters/types';
import { createSessionMatcher, parseLsofPaths } from './match';

const makeAdapter = (candidates: () => TranscriptCandidate[]): TranscriptAdapter => ({
  harness: 'claude',
  rootDir: (home) => `${home}/.claude/projects`,
  discover: async () => candidates(),
  parse: () => ({ messages: [], tools: [], hasEarlier: false }),
});

describe('createSessionMatcher', () => {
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

    // Multiple unclaimed candidates -> binds newest and flags ambiguous.
    const first = await matcher.resolve({
      paneKey: 'pane-1',
      adapter,
      home: '/tmp/home',
    });

    expect(first.state).toBe('ambiguous');
    expect(first.selected?.id).toBe('sess-new');

    // Second pane avoids candidate already claimed by pane-1 -> ready on sess-old.
    const second = await matcher.resolve({
      paneKey: 'pane-2',
      adapter,
      home: '/tmp/home',
    });

    expect(second.state).toBe('ready');
    expect(second.selected?.id).toBe('sess-old');

    // Sticky binding keeps pane-1 on sess-new as ready on subsequent refreshes.
    const sticky = await matcher.resolve({
      paneKey: 'pane-1',
      adapter,
      home: '/tmp/home',
    });

    expect(sticky.state).toBe('ready');
    expect(sticky.selected?.id).toBe('sess-new');

    // Explicit requestedSessionId switches cleanly to a discovered candidate.
    const switched = await matcher.resolve({
      paneKey: 'pane-1',
      adapter,
      home: '/tmp/home',
      requestedSessionId: 'sess-old',
    });

    expect(switched.state).toBe('ready');
    expect(switched.selected?.id).toBe('sess-old');

    // PID open-file check binds directly to the open transcript.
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
});

import { afterEach, beforeEach, expect, it } from 'bun:test';
import { appendFile, chmod, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import {
  claudeResponse,
  codexCount,
  codexSession,
  copilotRequest,
  copilotShutdown,
  copilotStart,
  logLines,
  piResponse,
  piSession,
  writeLog,
} from './logs.fixture';
import { createOutsideUsage } from './outside';
import type { FindModel } from './outside';

const NOW = Date.parse('2026-12-18T18:00:00.000Z');

const DAY = 86_400_000;

const SINCE = NOW - 31 * DAY;

const tokens = { input: 1000, output: 1000, cacheRead: 8000 };

const find: FindModel = (provider, id) =>
  ['anthropic', 'openai', 'github-copilot'].includes(provider)
    ? {
        id,
        name: id,
        provider,
        api: 'openai-responses',
        baseUrl: '',
        input: ['text'],
        cost: { input: 1, output: 10, cacheRead: 0.5, cacheWrite: 0 },
        reasoning: true,
        contextWindow: 200_000,
        maxTokens: 64_000,
      }
    : undefined;

const claudeLog = '.claude/projects/-work-chambers/s1.jsonl';

const said = (id: string, at = NOW) =>
  claudeResponse(
    { model: 'claude-opus-5-6', session: 's1', id, at, cwd: '/work/chambers' },
    tokens,
  );

const reader = () => {
  const read = createOutsideUsage({ HOME: home });

  return async () =>
    (await read(SINCE, 'UTC', find)).map(({ key, cwd, days }) => ({
      key,
      cwd,
      days: [...days].map(([day, models]) => [day, Object.fromEntries(models)]),
    }));
};

let home = '';

beforeEach(async () => {
  home = await mkdtemp(join(tmpdir(), 'visor-outside-usage-'));
});

afterEach(() => rm(home, { recursive: true, force: true }));

it('finds nothing on a machine where no agent has run', async () => {
  expect(await reader()()).toEqual([]);
});

it('counts a Claude Code response once however often it is logged, with its subagents', async () => {
  await writeLog(home, claudeLog, [
    { type: 'user', message: { content: 'the "usage" of a cube' } },
    said('m1'),
    said('m1'),
    said('m2', NOW - DAY),
    said('old', SINCE - DAY),
  ]);
  await writeLog(home, '.claude/projects/-work-chambers/s1/subagents/agent-a.jsonl', [
    said('m1'),
    { ...said('m3'), cwd: '/work/chambers/deep/inside' },
  ]);

  const once = { input: 1000, output: 1000, cacheRead: 8000, cacheWrite: 0, cost: 0.015 };

  expect(await reader()()).toEqual([
    {
      key: 's1',
      cwd: '/work/chambers',
      days: [
        [
          '2026-12-18',
          {
            'claude-code/claude-opus-5-6': {
              input: 2000,
              output: 2000,
              cacheRead: 16_000,
              cacheWrite: 0,
              cost: 0.03,
            },
          },
        ],
        ['2026-12-17', { 'claude-code/claude-opus-5-6': once }],
      ],
    },
  ]);
});

it('counts the rest when one log cannot be read', async () => {
  const locked = await writeLog(home, '.claude/projects/-work-chambers/s0.jsonl', [said('m0')]);

  await chmod(locked, 0o000);
  await writeLog(home, claudeLog, [said('m1')]);

  expect((await reader()()).map(({ key }) => key)).toEqual(['s1']);
});

it('reads on from where it stopped, waiting for a line still being written', async () => {
  const read = reader();
  const file = await writeLog(home, claudeLog, [said('m1')]);
  const spent = async () => Object.values((await read())[0]?.days[0]?.[1] ?? {})[0]?.output;

  expect(await spent()).toBe(1000);

  const next = logLines([said('m2')]);

  await appendFile(file, next.slice(0, 80));
  expect(await spent()).toBe(1000);

  await appendFile(file, next.slice(80));
  expect(await spent()).toBe(2000);
});

it('forgets what has left the range, and counts none of it again when its session resumes', async () => {
  const path = await writeLog(home, claudeLog, [said('old', NOW - 20 * DAY), said('new')]);

  await writeLog(home, '.claude/projects/-work-chambers/s2.jsonl', [
    claudeResponse(
      {
        model: 'claude-opus-5-6',
        session: 's2',
        id: 'gone',
        at: NOW - 20 * DAY,
        cwd: '/work/chambers',
      },
      tokens,
    ),
  ]);

  const read = createOutsideUsage({ HOME: home });

  const counted = async (since: number) =>
    (await read(since, 'UTC', find)).map(({ key, days }) => [
      key,
      [...days].map(([day, models]) => [day, models.get('claude-code/claude-opus-5-6')?.input]),
    ]);

  expect(await counted(SINCE)).toEqual([
    [
      's1',
      [
        ['2026-11-28', 1000],
        ['2026-12-18', 1000],
      ],
    ],
    ['s2', [['2026-11-28', 1000]]],
  ]);
  expect(await counted(NOW - DAY)).toEqual([['s1', [['2026-12-18', 1000]]]]);

  await appendFile(path, logLines([said('newer')]));

  expect(await counted(NOW - DAY)).toEqual([['s1', [['2026-12-18', 2000]]]]);
});

it('counts a Codex turn once when its count repeats or its session is archived', async () => {
  const read = reader();

  const lines = [
    ...codexSession('c1', '/work/chambers', 'gpt-6-astra'),
    codexCount(NOW, 10_000, tokens),
    codexCount(NOW, 10_000, tokens),
    codexCount(NOW, 20_000, tokens),
  ];

  const spent = [
    {
      key: 'c1',
      cwd: '/work/chambers',
      days: [
        [
          '2026-12-18',
          {
            'openai-codex/gpt-6-astra': {
              input: 2000,
              output: 2000,
              cacheRead: 16_000,
              cacheWrite: 0,
              cost: 0.03,
            },
          },
        ],
      ],
    },
  ];

  const file = await writeLog(home, '.codex/sessions/2026/12/18/rollout-c1.jsonl', lines);

  expect(await read()).toEqual(spent);

  await rm(file);
  await writeLog(home, '.codex/archived_sessions/rollout-c1.jsonl', lines);
  expect(await read()).toEqual(spent);
});

const copilotTokens = { model: 'gpt-6.1-sol', ...tokens };

const copilotSpend = async () =>
  (await reader()()).map(({ key, days }) => [
    key,
    ...days.flatMap(([, models]) =>
      Object.entries(models).map(([model, { output, input, cost }]) => ({
        model,
        input,
        output,
        cost,
      })),
    ),
  ]);

const requests = (count: number) => ({
  model: 'github-copilot/gpt-6.1-sol',
  input: 1000 * count,
  output: 1000 * count,
  cost: 0.015 * count,
});

it("counts each request Copilot's CLI recorded, and none of them again at shutdown", async () => {
  const shared = { sourceSessionId: 'p1', sequence: 2, usageId: 'u2' };

  await writeLog(home, '.copilot/session-state/p1/events.jsonl', [
    copilotStart('p1', '/work/chambers'),
    copilotRequest({ id: 'r1', at: NOW }, copilotTokens),
    copilotRequest({ id: 'r2', at: NOW, accounting: shared }, copilotTokens),
    copilotShutdown(
      { id: 'end', at: NOW },
      { model: 'gpt-6.1-sol', input: 2000, output: 2000, cacheRead: 16_000 },
    ),
  ]);
  await writeLog(home, '.copilot/session-state/p2/events.jsonl', [
    copilotStart('p2', '/work/chambers'),
    copilotRequest({ id: 'copy', at: NOW, accounting: shared }, copilotTokens),
  ]);
  await writeLog(home, '.copilot/session-state/p3/events.jsonl', [
    copilotStart('p3', '/work/chambers'),
    copilotShutdown({ id: 'end', at: NOW, watermarks: { p1: 2 } }, copilotTokens),
  ]);

  expect(await copilotSpend()).toEqual([['p1', requests(2)]]);
});

it('counts what each resume added when only shutdown totals were kept', async () => {
  const twice = { model: 'gpt-6.1-sol', input: 2000, output: 2000, cacheRead: 16_000 };

  await writeLog(home, '.copilot/session-state/p1/events.jsonl', [
    copilotStart('p1', '/work/chambers'),
    copilotShutdown({ id: 'first', at: NOW }, copilotTokens),
    copilotShutdown({ id: 'resumed', at: NOW }, twice),
    copilotShutdown({ id: 'from zero', at: NOW }, copilotTokens),
  ]);

  expect(await copilotSpend()).toEqual([['p1', requests(3)]]);
});

it('reads every provider a Pi session used, at the cost Pi logged, and a fork once', async () => {
  const lines = [
    piSession('pi1', '/work/chambers'),
    { type: 'message', id: 'a0', message: { role: 'user', content: 'How is "usage" today?' } },
    piResponse({ id: 'a1', at: NOW, provider: 'github-copilot', model: 'gpt-6.1-sol' }, tokens, 2),
    piResponse({ id: 'a2', at: NOW, provider: 'openai-codex', model: 'gpt-6-astra' }, tokens, 0),
  ];

  await writeLog(home, '.pi/agent/sessions/--work-chambers--/one.jsonl', lines);
  await writeLog(home, '.pi/agent/sessions/--work-chambers--/two.jsonl', [
    piSession('pi2', '/work/chambers'),
    ...lines.slice(1),
  ]);

  const once = { input: 1000, output: 1000, cacheRead: 8000, cacheWrite: 0 };

  expect(await reader()()).toEqual([
    {
      key: 'pi1',
      cwd: '/work/chambers',
      days: [
        [
          '2026-12-18',
          {
            'github-copilot/gpt-6.1-sol': { ...once, cost: 2 },
            'openai-codex/gpt-6-astra': { ...once, cost: 0.015 },
          },
        ],
      ],
    },
  ]);
});

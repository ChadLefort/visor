import { afterAll, beforeAll, expect, spyOn, test } from 'bun:test';
import { chmod, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type { LinkView } from '@visor/shared/link/link';
import { Hono } from 'hono';

import { failure } from '~/lib/http/middleware.server';
import { errorReporter } from '~/server/error-reports/reporter';
import { captureLogs } from '~/server/logging/logging.fixture';

import { readLinkedUsage } from './linked';
import { claudeResponse, codexSession, piSession, writeLog } from './outside/logs.fixture';
import { createOutsideUsage } from './outside/outside';
import { withoutDetails } from './private-failure';

const SECRET = 'wheatley';

const { lines, logAt } = captureLogs();

const reports: unknown[] = [];

let home = '';

let capture: ReturnType<typeof spyOn>;

beforeAll(async () => {
  home = await mkdtemp(join(tmpdir(), 'visor-usage-privacy-'));

  capture = spyOn(errorReporter, 'capture').mockImplementation((report) => {
    const { error } = report;

    reports.push(report, error?.message, error?.stack, error?.cause);
  });

  await logAt('debug');
});

afterAll(async () => {
  capture.mockRestore();
  await rm(home, { recursive: true, force: true });
});

const heard = () =>
  [...lines, ...reports.map((report) => Bun.inspect(report, { depth: 10 }))].join('\n');

test('names no path, project or log line when logs cannot be read or make no sense', async () => {
  const folder = `.claude/projects/-Users-${SECRET}`;

  const locked = await writeLog(home, `${folder}/${SECRET}-locked.jsonl`, [{ secret: SECRET }]);

  await chmod(locked, 0o000);

  await writeLog(home, `${folder}/${SECRET}.jsonl`, [
    `not JSON, but has "usage" and ${SECRET}`,
    { type: 'assistant', message: { usage: SECRET }, cwd: SECRET },
    claudeResponse(
      { model: SECRET, session: SECRET, id: SECRET, at: Date.now(), cwd: `/Users/${SECRET}` },
      { input: 1, output: 1, cacheRead: 1 },
    ),
  ]);
  await writeLog(home, `.codex/sessions/${SECRET}.jsonl`, codexSession(SECRET, SECRET, SECRET));
  await writeLog(home, `.pi/agent/sessions/${SECRET}.jsonl`, [piSession(SECRET, SECRET)]);

  const sessions = await createOutsideUsage({ HOME: home })(0, 'UTC', () => undefined);

  expect(sessions).toHaveLength(1);
  expect(heard()).toContain('EACCES');
  expect(heard()).not.toContain(SECRET);
});

test('says nothing of what a linked instance answered or refused', async () => {
  const link = {
    view: () =>
      ({
        linked: true,
        self: 'https://here.local',
        members: [
          { url: 'https://here.local', name: 'Here' },
          { url: 'https://there.local', name: SECRET },
          { url: 'https://refuses.local', name: SECRET },
        ],
      }) as unknown as LinkView,
    isAway: () => false,
    askUsage: async (url: string) => {
      if (url.includes('refuses')) throw new Error(`${SECRET} refused.`);

      return { own: [{ title: SECRET }], outside: [] };
    },
  };

  await readLinkedUsage(link, { range: '30d', timeZone: 'America/Chicago' });

  expect(heard()).not.toContain(SECRET);
});

test('a failed usage request reports where it failed and nothing it was reading', async () => {
  const app = new Hono().get('/usage', () =>
    withoutDetails(async () => {
      throw Object.assign(new TypeError(`${SECRET} is not a project`), {
        code: 'SQLITE_CORRUPT',
        cause: new Error(SECRET),
      });
    }),
  );

  app.onError(failure as never);

  expect((await app.request('/usage')).status).toBe(500);
  expect(reports.length).toBeGreaterThan(0);
  expect(heard()).toContain("Usage couldn't be read: SQLITE_CORRUPT");
  expect(heard()).toContain('privacy.test.ts');
  expect(heard()).not.toContain(SECRET);
});

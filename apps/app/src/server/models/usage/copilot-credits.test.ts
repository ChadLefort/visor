import { afterEach, beforeAll, beforeEach, expect, test } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { captureLogs } from '~/server/logging/logging.fixture';

import { createCopilotCredits } from './copilot-credits';
import { saveCopilotOrganization } from './copilot-source';

const NOW = Date.UTC(2026, 11, 27, 23, 30);

const { lines, logAt } = captureLogs();

beforeAll(() => logAt('debug'));

let directory: string;
let accounts: string;

beforeEach(async () => {
  directory = await mkdtemp(join(tmpdir(), 'visor-copilot-credits-'));
  accounts = join(directory, 'usage-accounts.json');
  await saveCopilotOrganization(accounts, 'aperture');
});

afterEach(() => rm(directory, { recursive: true, force: true }));

type Use = { model: string; credits: number; billed?: number };

const billing = (uses: Use[], user = 'Chell') =>
  Response.json({
    user,
    usageItems: uses.map(({ model, credits, billed = 0 }) => ({
      model,
      grossQuantity: credits,
      grossAmount: credits / 100,
      netAmount: billed,
    })),
  });

const github = (days: Record<string, Use[]>, answer = billing) => {
  const asked: string[] = [];

  const fetcher = async (path: string) => {
    if (path === 'user') return Response.json({ login: 'chell' });

    const url = new URL(path, 'https://api.github.com');
    const part = (name: string) => (url.searchParams.get(name) ?? '').padStart(2, '0');
    const day = `${part('year')}-${part('month')}-${part('day')}`;

    expect(url.pathname).toBe('/organizations/aperture/settings/billing/ai_credit/usage');
    expect(url.searchParams.get('user')).toBe('chell');
    asked.push(day);

    return answer(days[day] ?? []);
  };

  return { asked, fetcher };
};

const DAYS = {
  '2026-12-21': [{ model: 'Claude Haiku 5.5', credits: 10 }],
  '2026-12-25': [
    { model: 'GPT-6 Luna', credits: 40 },
    { model: 'Claude Haiku 5.5', credits: 2.5 },
  ],
};

test('charts the owner’s credits by day, the most used model first', async () => {
  const { fetcher } = github(DAYS);

  expect(await createCopilotCredits(accounts, fetcher, { now: () => NOW })('7d')).toEqual({
    days: [21, 22, 23, 24, 25, 26, 27].map((day) => `2026-12-${day}`),
    models: [
      { name: 'GPT-6 Luna', daily: [0, 0, 0, 0, 40, 0, 0] },
      { name: 'Claude Haiku 5.5', daily: [10, 0, 0, 0, 2.5, 0, 0] },
    ],
    note: expect.stringContaining("52.5 credits, worth $0.53, covered by aperture's plan."),
  });
});

test('says what was billed beyond the plan, and when nothing was used', async () => {
  const paid = github({ '2026-12-25': [{ model: 'GPT-6 Luna', credits: 400, billed: 1.5 }] });
  const none = github({});

  expect(
    (await createCopilotCredits(accounts, paid.fetcher, { now: () => NOW })('7d')).note,
  ).toContain("worth $4.00, $1.50 of it billed beyond aperture's plan.");
  expect(
    await createCopilotCredits(accounts, none.fetcher, { now: () => NOW })('30d'),
  ).toMatchObject({
    models: [],
    note: 'You used no Copilot credits through aperture in these 30 days.',
  });
});

test.each([
  ['America/Chicago', Date.UTC(2026, 11, 28, 2)],
  ['Asia/Tokyo', Date.UTC(2026, 11, 27, 20)],
])('ends on a day that has begun both at GitHub and in %s', async (timeZone, now) => {
  const { fetcher } = github({});

  const credits = createCopilotCredits(accounts, fetcher, {
    now: () => now,
    timeZone: () => timeZone,
  });

  expect((await credits('7d')).models).toEqual([]);
  expect((await credits('7d')).days.at(-1)).toBe('2026-12-27');
});

test('asks again only for the days GitHub may still be adding to', async () => {
  const { asked, fetcher } = github(DAYS);
  const credits = createCopilotCredits(accounts, fetcher, { now: () => NOW });
  const first = await credits('30d');

  expect(asked).toHaveLength(30);

  asked.length = 0;

  expect(await credits('30d')).toEqual(first);
  expect(asked.toSorted()).toEqual(['2026-12-25', '2026-12-26', '2026-12-27']);
});

test('asks once more for a day it read while GitHub was still adding to it', async () => {
  const days: Record<string, Use[]> = { '2026-12-27': [{ model: 'GPT-6 Luna', credits: 10 }] };
  const { asked, fetcher } = github(days);
  let now = NOW;
  const credits = createCopilotCredits(accounts, fetcher, { now: () => now });

  expect((await credits('7d')).models).toMatchObject([{ daily: [0, 0, 0, 0, 0, 0, 10] }]);

  days['2026-12-27'] = [{ model: 'GPT-6 Luna', credits: 40 }];
  now += 4 * 86_400_000;

  const later = await credits('7d');

  expect(later.models).toMatchObject([{ daily: [0, 0, 40, 0, 0, 0, 0] }]);
  expect(later.note).toContain('40 credits');

  asked.length = 0;

  expect(await credits('7d')).toEqual(later);
  expect(asked).not.toContain('2026-12-27');
});

test('keeps the finished days of two organizations at once', async () => {
  const { asked, fetcher } = github(DAYS);
  let now = NOW;

  const credits = createCopilotCredits(
    accounts,
    (path) => fetcher(path.replace('black-mesa', 'aperture')),
    { now: () => now },
  );

  const readBoth = async () => {
    await saveCopilotOrganization(accounts, 'aperture');
    await credits('30d');
    await saveCopilotOrganization(accounts, 'black-mesa');
    await credits('30d');
  };

  await readBoth();
  now += 86_400_000;
  await readBoth();
  asked.length = 0;
  await readBoth();

  expect(new Set(asked)).toEqual(new Set(['2026-12-26', '2026-12-27', '2026-12-28']));
});

test('asks GitHub nothing until an organization is chosen', async () => {
  await saveCopilotOrganization(accounts, null);

  const credits = createCopilotCredits(accounts, async () => {
    throw new Error('GitHub was asked.');
  });

  expect(await credits('30d')).toEqual({ days: [], models: [] });
});

test.each([
  [
    'answers for somebody else',
    async () => billing([{ model: 'GPT-6 Luna', credits: 9 }], 'glados'),
  ],
  ['refuses', async () => Response.json({ message: 'glados said no' }, { status: 403 })],
  ['can’t be reached', () => Promise.reject(new TypeError('glados unplugged aperture'))],
])('shows and logs nobody’s use when GitHub %s', async (_case, answer) => {
  const failing = async (path: string) =>
    path === 'user' ? Response.json({ login: 'chell' }) : answer();

  lines.length = 0;

  expect(await createCopilotCredits(accounts, failing, { now: () => NOW })('7d')).toEqual({
    days: [],
    models: [],
    note: "Your Copilot credits through aperture couldn't be read from GitHub.",
  });
  expect(lines.join('\n')).toContain("Copilot credits couldn't be read");
  expect(lines.join('\n')).not.toMatch(/glados|aperture|chell/i);
});

import { describe, expect, it } from 'bun:test';

import { largestMove, partsOutOfPlace, screenshotPath } from './shift';
import type { Box, PageShift } from './shift';
import { pagePath, SHIFT_PAGES, SIZES, VISITS } from './shift-pages';
import { shiftReport } from './shift-report';

const box = (top: number, height = 40) => ({
  left: 0,
  top,
  width: 100,
  height,
});

const result = (boxes: [PageShift['loading']['boxes'], PageShift['loaded']['boxes']]) => ({
  page: 'list',
  size: 'laptop' as const,
  visit: 'return' as const,
  height: 600,
  url: 'http://127.0.0.1:1/list',
  loading: { boxes: boxes[0], rows: 1, bones: 4, at: 100 },
  loaded: { boxes: boxes[1], rows: 3, bones: 0, at: 900 },
  shifts: [{ value: 0.12, at: 400, sources: ['footer'] }],
  total: 0.12,
  whileLoading: 0,
  unsettled: false,
});

const snapshot = (boxes: Record<string, Box | null>) => ({ boxes, rows: null, bones: 0, at: 0 });

const outOfPlace = (loading: Box | null, loaded: Box | null) =>
  partsOutOfPlace({ loading: snapshot({ part: loading }), loaded: snapshot({ part: loaded }) })
    .length > 0;

describe('partsOutOfPlace', () => {
  it('lets a part off by a rounding pixel stay put', () => {
    expect(outOfPlace(box(10), box(11))).toBe(false);
  });

  it('counts a part that moved, resized or only showed once loaded', () => {
    expect(outOfPlace(box(10), box(30))).toBe(true);
    expect(outOfPlace(box(10), box(10, 60))).toBe(true);
    expect(outOfPlace(null, box(10))).toBe(true);
  });

  it("doesn't count a part the loaded page doesn't have", () => {
    expect(outOfPlace(box(10), null)).toBe(false);
    expect(partsOutOfPlace({ loading: snapshot({}), loaded: snapshot({}) })).toEqual([]);
  });
});

it('lists the parts out of place and reports each with its change', () => {
  const measured = result([
    { list: box(0), footer: box(40), toolbar: null },
    { list: box(0, 180), footer: box(180), toolbar: box(0) },
  ]);

  expect(partsOutOfPlace(measured)).toEqual(['list', 'footer', 'toolbar']);

  const report = shiftReport([measured], ['project chat'], '/out');

  expect(report).toContain('The demo had nothing to show for: project chat.');
  expect(report).toContain('| list | laptop | return | 0.120 | 0.000 | 140 px | 4 | 1 → 3 |');
  expect(report).toContain('### list, laptop, return visit');
  expect(report).toContain('[loading](list-laptop-return-loading.png)');
  expect(report).toContain('footer (moved 0, 140)');
  expect(report).toContain('toolbar (appeared)');
  expect(report).toContain('| list | 0, 0, 100×40 | 0, 0, 100×180 | grew 0, 140 |');
});

it('takes the furthest move of a part in sight, not a block growing or one below the fold', () => {
  expect(
    largestMove(
      result([
        { header: box(0), list: box(40, 100), below: box(700), gone: box(50) },
        { header: box(30), list: box(70, 900), below: box(1500), gone: null },
      ]),
    ),
  ).toBe(30);
});

it('names every page once, with a budget for each visit and size', () => {
  const names = SHIFT_PAGES.map(({ name }) => name);

  expect(new Set(names).size).toBe(names.length);

  for (const { budget } of SHIFT_PAGES) {
    expect(Object.keys(budget).toSorted()).toEqual([...VISITS].toSorted());

    for (const visit of VISITS) {
      expect(Object.keys(budget[visit]).toSorted()).toEqual(
        SIZES.map(({ name }) => name).toSorted(),
      );
    }
  }
});

it('keeps a first visit’s screenshots under their old names and marks a return visit’s', () => {
  expect(screenshotPath('/out', 'GitHub actions run', 'phone', 'first', 'loading')).toBe(
    '/out/github-actions-run-phone-loading.png',
  );
  expect(screenshotPath('/out', 'GitHub actions run', 'phone', 'return', 'loaded')).toBe(
    '/out/github-actions-run-phone-return-loaded.png',
  );
});

it('finds paths with keys the demo made up, or none when it has nothing', () => {
  const chat = SHIFT_PAGES.find(({ name }) => name === 'chat');
  const project = SHIFT_PAGES.find(({ name }) => name === 'project edit');

  if (!chat || !project) throw new Error('The chat and project pages are missing.');

  expect(pagePath(chat, { chats: [{ key: 'chat-1' }] })).toBe('/chat/chat-1');
  expect(pagePath(chat, { chats: [] })).toBeUndefined();
  expect(pagePath(project, { chats: [], projects: [{ path: '/a b' }] })).toBe(
    '/projects/edit?project=%2Fa%20b',
  );
});

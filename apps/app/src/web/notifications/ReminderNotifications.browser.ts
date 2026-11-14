import type { Page } from '@playwright/test';
import { expect, test } from '@visor/testing/browser.fixture';
import * as z from 'zod';

// Resolves once the page has drawn a few frames, so the effects a change starts have run.
const frames = (page: Page) =>
  page.evaluate(
    () =>
      new Promise<void>((resolve) =>
        requestAnimationFrame(() =>
          requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
        ),
      ),
  );

const ShownSchema = z.array(
  z.object({ title: z.string(), target: z.object({ path: z.string() }) }),
);

const shown = async (page: Page) => ShownSchema.parse(await page.evaluate('fixture.shown'));

type Switches = {
  events: boolean;
  todos: boolean;
  homeAssistant: boolean;
  held?: { todos: boolean; events: boolean; away: boolean };
};

const plan = (page: Page, switches: Switches) =>
  page.evaluate((value) => Reflect.get(window, 'fixture').plan(value), switches);

test.beforeEach(async ({ page, openFixture }) => {
  await openFixture(new URL('./ReminderNotifications.fixture.tsx', import.meta.url), {
    styles: false,
  });
  await expect.poll(() => page.evaluate('Boolean(window.fixture)')).toBe(true);
  await frames(page);
});

test('the Mac app in front shows each reminder natively once, as the owner’s switches allow', async ({
  page,
}) => {
  // To-do reminders off: only the meeting shows, while the app is in front.
  await plan(page, { events: true, todos: false, homeAssistant: true });
  await expect.poll(async () => (await shown(page)).length).toBe(1);

  const [first] = await shown(page);

  // The clock it reads moves every half minute, so the count may be a minute behind.
  expect(first?.title).toMatch(/^Standup · In 1[01] min$/);
  expect(first?.target.path).toMatch(
    /^\/calendar\?date=\d{4}-\d{2}-\d{2}&home=calendar\.work%7Cstandup%7C1$/,
  );

  // Each fires once; switching to-dos back on brings the due one, and nothing twice.
  await plan(page, { events: true, todos: true, homeAssistant: true });
  await expect.poll(async () => (await shown(page)).length).toBe(2);
  await plan(page, { events: true, todos: true, homeAssistant: true });
  await frames(page);
  expect((await shown(page)).map(({ title }) => title.slice(0, 10))).toEqual([
    'Standup · ',
    'Water the ',
  ]);
});

test('a linked instance that doesn’t lead leaves Home Assistant reminders to the one that does', async ({
  page,
}) => {
  // Its own to-do shows, which is how the page is known to have planned; the meeting never does.
  await plan(page, { events: true, todos: true, homeAssistant: false });
  await expect.poll(async () => (await shown(page)).length).toBe(1);
  await frames(page);
  expect((await shown(page)).map(({ title }) => title.slice(0, 10))).toEqual(['Water the ']);
});

test('a linked instance holds synced to-do reminders for the leader, and shows them late once it leads', async ({
  page,
}) => {
  const on = { events: true, todos: true, homeAssistant: true };

  // The leader is away, so the due to-do waits here rather than showing.
  await plan(page, { ...on, held: { todos: true, events: false, away: true } });
  await expect.poll(async () => (await shown(page)).length).toBe(1);
  await frames(page);
  expect((await shown(page)).map(({ title }) => title.slice(0, 10))).toEqual(['Standup · ']);

  // Made lead, it shows the to-do that waited.
  await plan(page, on);
  await expect.poll(async () => (await shown(page)).length).toBe(2);
  expect((await shown(page))[1]?.title).toBe('Water the plants is due');
});

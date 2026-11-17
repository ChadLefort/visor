import type { Page } from '@playwright/test';

import { expect, FRAME_SCREEN, photoShown, test } from '../testing/frame.fixture';
import { FIXTURE_CHAT } from '../testing/sections.fixture';

test.use(FRAME_SCREEN);

const openToday = async (page: Page) => {
  await photoShown(page);
  await page.getByRole('button', { name: 'Show today' }).tap();
};

/** Every button in `scope` at least 48 px each way, as the frame's touch targets are. */
const targetsFit = (page: Page, scope: string) =>
  page.evaluate(
    (selector) =>
      [...document.querySelectorAll(`${selector} button`)]
        .map((element) => element.getBoundingClientRect())
        .filter((box) => box.width > 0)
        .every((box) => box.width >= 48 && box.height >= 48),
    scope,
  );

test('an event opens as a card over Today, closed by its button or a tap outside', async ({
  page,
  openFrame,
}) => {
  await openFrame();
  await openToday(page);

  const row = page.locator('.card.events').getByRole('button', { name: /Dentist/ });

  await row.tap();

  const card = page.getByRole('dialog', { name: 'Dentist' });

  await expect(card).toBeVisible();
  await expect(
    // Four hours on, which is tomorrow late in the evening.
    card.getByText(/^(Today|Tomorrow), \d{1,2}:\d{2}(\s[AP]M)? to \d{1,2}:\d{2}\s[AP]M$/),
  ).toBeVisible();
  await expect(card.getByText(/^In \d/)).toBeVisible();
  await expect(card.getByText('Maple Dental, 12 Main St')).toBeVisible();
  await expect(card.getByText('Family')).toBeVisible();
  await expect(
    card.getByText(/Bring the insurance card\.\s+Ask about the night guard\./),
  ).toBeVisible();

  // The card sits inside the frame, and Today stays behind it.
  const box = await card.locator('.modal-card').boundingBox();

  expect(box?.width).toBe(640);
  expect((box?.y ?? 0) + (box?.height ?? 0)).toBeLessThanOrEqual(800);
  expect(await targetsFit(page, '.modal-card')).toBe(true);

  await card.getByRole('button', { name: 'Close' }).tap();
  await expect(card).toHaveCount(0);
  await expect(row).toBeFocused();

  // An event without a place or notes leaves those rows out.
  await page
    .locator('.card.events')
    .getByRole('button', { name: /Standup/ })
    .tap();
  await expect(page.getByRole('dialog', { name: 'Standup' })).toBeVisible();
  await expect(page.getByText('Where', { exact: true })).toHaveCount(0);
  await expect(page.getByText('Notes', { exact: true })).toHaveCount(0);
  await page.mouse.click(40, 760);
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.getByRole('heading', { name: 'Needs you' })).toBeVisible();
});

test('a to-do opens as a card and is marked done there; its box still ticks it', async ({
  page,
  frame,
  openFrame,
}) => {
  await openFrame();
  await openToday(page);

  const todos = page.locator('.card.todos');

  await todos.getByRole('checkbox', { name: 'Done: Replace furnace filter' }).tap();
  await expect.poll(() => frame.calls.map(({ path }) => path)).toContain('/todos/filter');

  await todos.getByRole('button', { name: /Call the plumber/ }).tap();

  const card = page.getByRole('dialog', { name: 'Call the plumber' });

  await expect(card.getByText(/^Due \w+day, \w+ \d+$/)).toBeVisible();
  await expect(card.getByText('Overdue', { exact: true })).toBeVisible();
  await expect(card.getByText('To-dos')).toBeVisible();
  await expect(
    card.getByText('The kitchen sink drains slowly. Ask for Thursday morning.'),
  ).toBeVisible();
  // Its links: a chat the frame can show opens; a ticket and a web page are named only.
  await expect(card.getByText('TEST-1187 Fix the export')).toBeVisible();
  await expect(card.getByText('plumbing.example.com')).toBeVisible();
  await expect(card.getByRole('button', { name: /TEST-1187|plumbing/ })).toHaveCount(0);
  expect(await targetsFit(page, '.modal-card')).toBe(true);

  await card.getByRole('button', { name: 'Mark done' }).tap();
  await expect(card.getByRole('button', { name: 'Mark not done', pressed: true })).toBeVisible();
  expect(frame.calls.at(-1)).toEqual({ path: '/todos/plumber', body: { done: true } });

  await card.getByRole('button', { name: /Porch lights at sunset/ }).tap();
  await expect(
    page.getByRole('heading', { name: 'Porch lights at sunset', level: 1 }),
  ).toBeVisible();
  await page.getByRole('button', { name: /^Back to/ }).tap();
  await todos.getByRole('button', { name: /Book the oil change/ }).tap();
  await expect(page.getByRole('dialog').getByText("Comes back once it's done")).toBeVisible();
});

test('a chat on Working opens read-only, and Talk about it starts a satellite for it', async ({
  page,
  frame,
  openFrame,
}) => {
  await openFrame();
  await openToday(page);

  const working = page.locator('.card.working');

  // A ticket's row doesn't open: only a chat outside every project does, here or on Mac M3.
  await expect(working.getByRole('button')).toHaveCount(2);
  await working.getByRole('button', { name: /Porch lights at sunset/ }).tap();

  await expect(
    page.getByRole('heading', { name: 'Porch lights at sunset', level: 1 }),
  ).toBeVisible();
  await expect(page.getByText('Working', { exact: true })).toBeVisible();

  // The conversation's own items, not those of a reply's lists.
  const messages = page.getByRole('log', { name: 'Conversation' }).locator(':scope > li');

  await expect(messages).toHaveCount(6);
  // The owner's messages show their markdown too, code blocks included.
  await expect(messages.nth(2).locator('code')).toHaveText('condition: time');
  await expect(messages.nth(2).locator('pre')).toHaveText('weekday: [mon, tue, wed, thu, fri]');
  await expect(messages.nth(3)).toContainText('Setting it up for Monday to Friday now.');
  await expect(page.getByRole('textbox')).toHaveCount(0);
  await expect(page.getByText('Read only here')).toBeVisible();
  expect(await targetsFit(page, '.active')).toBe(true);

  await page.getByRole('button', { name: 'Talk about it' }).tap();
  await expect(page.getByRole('status')).toContainText('Listening on Kitchen Voice');
  await expect(messages.last()).toHaveText('Listening…');
  expect(frame.calls.at(-1)?.path).toBe(`/chats/${FIXTURE_CHAT}/listen`);

  await page.getByRole('button', { name: 'Stop listening' }).tap();
  await expect(page.getByRole('button', { name: 'Talk about it' })).toBeVisible();
  await expect.poll(() => frame.calls.at(-1)?.path).toBe(`/chats/${FIXTURE_CHAT}/stop`);
});

test("a linked instance's report shows in its place, under its name and badge", async ({
  page,
  openFrame,
}) => {
  await openFrame();
  await openToday(page);
  await page
    .locator('.card.working')
    .getByRole('button', { name: /Porch lights at sunset/ })
    .tap();

  const messages = page.getByRole('log', { name: 'Conversation' }).locator(':scope > li');
  const report = messages.last();

  await expect(messages.nth(4)).toHaveText(
    '@glados can the porch camera still see the steps then?',
  );
  await expect(report.locator('.chat-from')).toHaveText('GLaDOS');
  await expect(report.locator('strong', { hasText: '11 PM' })).toBeVisible();
  // Its badge where Visor's mark goes: the server's icon on GLaDOS's color, left of its words.
  await expect(report.locator('.chat-mark')).toHaveCount(0);

  const badge = report.locator('.chat-badge');

  await expect(badge.locator('svg')).toHaveCount(1);
  expect(await badge.evaluate((element) => getComputedStyle(element).backgroundColor)).toBe(
    'rgb(78, 201, 176)',
  );

  const [mark, name] = await Promise.all([
    badge.boundingBox(),
    report.locator('.chat-from').boundingBox(),
  ]);

  expect((mark?.x ?? 0) + (mark?.width ?? 0)).toBeLessThanOrEqual(name?.x ?? 0);
  expect(await targetsFit(page, '.active')).toBe(true);
});

test('a reply shows its markdown, and a tapped link its address on a card, going nowhere', async ({
  page,
  openFrame,
}) => {
  await openFrame();
  await openToday(page);
  await page
    .locator('.card.working')
    .getByRole('button', { name: /Porch lights at sunset/ })
    .tap();

  const reply = page.locator('.chat-visor').first();

  await expect(reply.locator('strong')).toHaveText('Home Assistant automation');
  await expect(reply.locator('em')).toHaveText('on');
  await expect(reply.locator('ol > li')).toHaveCount(2);
  await expect(reply.locator('ol ul > li')).toHaveText('only on days someone is home');
  await expect(reply.locator('code')).toHaveText('23:00');
  expect(await reply.locator('code').evaluate((code) => getComputedStyle(code).fontFamily)).toMatch(
    /JetBrains Mono/,
  );
  // Inline code in the theme's string color, as the app shows it, and code blocks as Visor sent them.
  expect(await reply.locator('code').evaluate((code) => getComputedStyle(code).color)).toBe(
    'rgb(206, 145, 120)',
  );
  await expect(reply.locator('pre')).toContainText('platform: sun');
  await expect(reply.getByRole('columnheader')).toHaveText(['When', 'Lights', 'Brightness']);
  await expect(reply.getByRole('row')).toHaveCount(3);
  expect(
    await reply
      .getByRole('cell', { name: '80%' })
      .evaluate((cell) => getComputedStyle(cell).textAlign),
  ).toBe('right');
  await expect(reply.locator('blockquote')).toContainText('Sunset moves through the year');
  // No markdown left showing as its characters.
  expect(await reply.innerText()).not.toMatch(/\*\*|\| :--|^>|\]\(/m);

  // Everything inside the reply's column; the table scrolls in place when it can't fit.
  const [column, table] = await Promise.all([
    reply.locator(':scope > div').boundingBox(),
    reply.locator('table').boundingBox(),
  ]);

  expect((table?.x ?? 0) + (table?.width ?? 0)).toBeLessThanOrEqual(
    (column?.x ?? 0) + (column?.width ?? 0),
  );

  const address = page.url();

  await reply.getByRole('link', { name: 'the automation docs' }).tap();

  const card = page.getByRole('dialog', { name: 'the automation docs' });

  await expect(card.getByText('https://www.home-assistant.io/docs/automation/')).toBeVisible();
  await expect(card.getByText(/no browser/)).toBeVisible();
  expect(await targetsFit(page, '.modal-card')).toBe(true);
  expect(page.url()).toBe(address);

  // A QR code of the address: version 4's 33 modules, inside a quiet zone of four, dark on white,
  // big enough to scan across a room, on a card in the middle of the screen.
  const code = card.getByRole('img', { name: 'QR code of the address' });

  await expect(code).toHaveAttribute('data-modules', '33');
  await expect(code).toHaveAttribute('viewBox', '0 0 41 41');
  expect(
    await code.locator('path').evaluate((path) => {
      const box = (path as SVGPathElement).getBBox();

      return [box.x, box.y, box.width, box.height];
    }),
  ).toEqual([4, 4, 33, 33]);
  expect(await code.evaluate((svg) => getComputedStyle(svg).backgroundColor)).toBe(
    'rgb(255, 255, 255)',
  );

  const [image, panel] = await Promise.all([
    code.boundingBox(),
    card.locator('.modal-card').boundingBox(),
  ]);

  expect(image?.width).toBeGreaterThanOrEqual(320);
  expect(image?.height).toBeCloseTo(image?.width ?? 0, 1);
  // Once it has risen into place.
  await expect
    .poll(async () => {
      const box = await card.locator('.modal-card').boundingBox();

      return Math.abs((box?.y ?? 0) + (box?.height ?? 0) / 2 - 400);
    })
    .toBeLessThan(2);
  expect((panel?.y ?? 0) + (panel?.height ?? 0)).toBeLessThanOrEqual(800);

  await card.locator('.modal-footer').getByRole('button', { name: 'Close' }).tap();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.getByText('Read only here')).toBeVisible();
});

test("a question in Needs you opens its chat; a linked instance's opens without Talk", async ({
  page,
  openFrame,
}) => {
  await openFrame();
  await openToday(page);

  // What runs on Mac M3 has that instance's badge beside its name, small.
  const where = page.locator('.card.working .row-end', { hasText: 'Mac M3' });

  await expect(where.locator('.chat-badge.is-small svg')).toHaveCount(1);
  expect((await where.locator('.chat-badge').boundingBox())?.width).toBe(22);

  // The question's words open its chat; its answers stay buttons of their own.
  await page
    .locator('.card.needs')
    .getByRole('button', { name: /Turn them on at sunset on weekdays only/ })
    .tap();
  await expect(
    page.getByRole('heading', { name: 'Porch lights at sunset', level: 1 }),
  ).toBeVisible();
  await page.getByRole('button', { name: /^Back to/ }).tap();

  await page
    .locator('.card.working')
    .getByRole('button', { name: /Sync the photo albums/ })
    .tap();
  await expect(
    page.getByRole('heading', { name: 'Sync the photo albums', level: 1 }),
  ).toBeVisible();
  await expect(page.getByText('On Mac M3', { exact: true })).toBeVisible();
  // Under Mac M3's badge, its laptop on its color, before the title.
  expect(
    await page
      .locator('.detail-header .chat-badge')
      .evaluate((badge) => [
        getComputedStyle(badge).backgroundColor,
        badge.querySelectorAll('svg').length,
      ]),
  ).toEqual(['rgb(86, 156, 214)', 1]);
  await expect(page.getByText('This chat is on Mac M3. Answer it there.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Talk about it' })).toHaveCount(0);
  expect(await targetsFit(page, '.active')).toBe(true);
});

test('a chat Visor no longer shows says so rather than its bar', async ({
  page,
  frame,
  openFrame,
}) => {
  const today = frame.section('today') as { working: { chat?: string }[] };

  frame.push('today', {
    ...today,
    working: today.working.map((work) =>
      work.chat ? { ...work, chat: 'chat-00000000-0000-4000-8000-000000000000' } : work,
    ),
  });
  await openFrame();
  await openToday(page);
  await page
    .locator('.card.working')
    .getByRole('button', { name: /Porch lights/ })
    .tap();

  await expect(page.getByText('No longer on Today')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Talk about it' })).toHaveCount(0);
});

test('a weather card opens the full weather: now, its readings, 12 hours and the week', async ({
  page,
  openFrame,
}) => {
  await openFrame();
  await openToday(page);
  await page.getByRole('button', { name: 'Weather' }).tap();
  await page.getByRole('button', { name: 'Full forecast' }).nth(1).tap();

  await expect(page.getByRole('heading', { name: 'Weather', level: 1 })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Now' })).toContainText('Feels like 44°');

  const details = page.getByRole('region', { name: 'Details' });

  for (const [label, value] of [
    ['Wind', '8 mph NW'],
    ['Humidity', '62%'],
    ['UV index', '2, low'],
    ['Dew point', '36°'],
    ['Pressure', '30.1 inHg'],
    ['Visibility', '10 mi'],
  ])
    await expect(details.locator('.wd-tile', { hasText: label })).toContainText(value);

  // Six tiles at most: cloud cover is the one past them.
  await expect(details.locator('.wd-tile')).toHaveCount(6);

  await expect(page.locator('.wd-hour')).toHaveCount(12);
  await expect(page.getByText(/^Sunrise /)).toBeVisible();
  await expect(page.locator('.wd-day')).toHaveCount(7);
  // Everything fits the frame, nothing to scroll.
  expect(
    await page.evaluate(() =>
      [...document.querySelectorAll('.wd-body .weather-card, .wd-tiles')]
        .filter(
          (card) =>
            card.scrollHeight > card.clientHeight + 1 || card.getBoundingClientRect().bottom > 800,
        )
        .map((card) => `${card.className} ${card.scrollHeight}/${card.clientHeight}`),
    ),
  ).toEqual([]);
  expect(await targetsFit(page, '.active')).toBe(true);

  await page.getByRole('button', { name: 'Back to Weather' }).tap();
  await expect(page.getByRole('button', { name: 'Weather' })).toHaveAttribute(
    'aria-current',
    'page',
  );
});

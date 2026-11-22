import type { Page } from '@playwright/test';
import { expect, fakeBackend, test } from '@visor/testing/browser.fixture';

// Stays in Chrome: these are the sidebar rows' layout at its widths and densities.

const open = async (
  page: Page,
  openFixture: (entry: URL, options?: { search?: string }) => Promise<void>,
  search: string,
) => {
  // Asked right before opening something there: GLaDOS doesn't answer.
  await fakeBackend(page, (request) =>
    new URL(request.url).pathname === '/api/instances/status'
      ? Response.json({ online: false })
      : undefined,
  );
  await openFixture(new URL('./PriorityList.fixture.tsx', import.meta.url), { search });
  await expect(page.locator('.ticket-item')).toHaveCount(4);
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
};

const row = (page: Page, text: string) => page.locator('.ticket-item').filter({ hasText: text });

// Where the row's title and its warning sit, and how wide the title is.
const lines = (page: Page, text: string) =>
  row(page, text).evaluate((item) => {
    const box = (selector: string) => item.querySelector(selector)?.getBoundingClientRect();
    const summary = box('.ticket-summary');
    const warning = box('.instance-unanswered');

    return {
      summary: Math.round(summary?.width ?? 0) > 60,
      ownLine: !!summary && !!warning && warning.top >= summary.bottom - 1,
      inside: !!warning && warning.right <= item.getBoundingClientRect().right + 1,
    };
  });

test("a compact linked row that isn't answered keeps its title and says so on a line of its own", async ({
  page,
  openFixture,
}) => {
  await open(page, openFixture, '?cards=compact&width=320');
  await row(page, 'Show saved carts').click();
  await expect(row(page, 'Show saved carts').getByRole('status')).toHaveText(
    "GLaDOS isn't answering.",
  );
  expect(await lines(page, 'Show saved carts')).toEqual({
    summary: true,
    ownLine: true,
    inside: true,
  });
});

test("a chat waiting on an instance that isn't answering says so and opens its own conversation", async ({
  page,
  openFixture,
}) => {
  await open(page, openFixture, '?cards=compact&width=320');
  await row(page, 'Audit the staging migrations').click();
  await expect(row(page, 'Audit the staging migrations').getByRole('status')).toHaveText(
    "GLaDOS isn't answering.",
  );
  await expect(page.getByLabel('Opened')).toHaveText('chat-audit');
  expect(await lines(page, 'Audit the staging migrations')).toEqual({
    summary: true,
    ownLine: true,
    inside: true,
  });
});

test("a chat's line about another instance quotes names and titles as they are", async ({
  page,
  openFixture,
}) => {
  await open(page, openFixture, '?cards=comfortable&width=320');

  // innerText reads the text as drawn, case and all.
  const detail = (text: string) =>
    row(page, text)
      .locator('.ticket-item-stage')
      .evaluate((element) => (element instanceof HTMLElement ? element.innerText : ''));

  // GLaDOS is named by its badge, its full name its tooltip.
  const from = row(page, 'Draft release notes').locator('.ticket-item-stage');

  await expect(from.getByRole('img', { name: 'GLaDOS' })).toHaveAttribute('title', 'GLaDOS');
  await expect(from.locator('.instance-mark .mono')).toHaveCount(0);
  expect(await detail('Draft release notes')).toMatch(/^from\s.*release notes for the week$/s);
  expect(await detail('Audit the staging migrations')).toBe('GLaDOS asks a question');
});

for (const [cards, width] of [
  ['compact', 320],
  ['compact', 390],
  ['comfortable', 320],
] as const)
  test(`a ${cards} row on another instance ends with its mark at ${width}px, its title giving way`, async ({
    page,
    openFixture,
  }) => {
    await open(page, openFixture, `?cards=${cards}&width=${width}`);

    const linked = row(page, 'Show saved carts');
    const mark = linked.getByRole('img', { name: 'On GLaDOS' });

    // The key slot holds keys only: a chat there has none, and the instance isn't one.
    await expect(linked.locator('.ticket-item-top > .mono')).toHaveCount(0);
    await expect(mark).toHaveAttribute('title', 'GLaDOS');

    const sizes = await linked.evaluate((item) => {
      const box = (selector: string) => item.querySelector(selector)?.getBoundingClientRect();
      const mark = item.querySelector('.instance-mark');
      const title = box('.ticket-summary');
      const end = box('.instance-mark');

      return {
        whole: !!mark && mark.scrollWidth <= mark.clientWidth + 1,
        oneLine: (end?.height ?? 0) <= 21,
        afterTitle: !!title && !!end && end.left >= title.right - 1,
        inside: !!end && end.right <= item.getBoundingClientRect().right + 1,
        focusable:
          mark instanceof HTMLElement &&
          (mark.tabIndex >= 0 || !!mark.querySelector('a, button, [tabindex]')),
      };
    });

    expect(sizes).toEqual({
      whole: true,
      oneLine: true,
      afterTitle: true,
      inside: true,
      focusable: false,
    });
  });

for (const width of [320, 220])
  test(`a compact ticket row keeps its key and a readable title at ${width}px`, async ({
    page,
    openFixture,
  }) => {
    await open(page, openFixture, `?cards=compact&width=${width}`);

    const sizes = await row(page, 'Fix the login redirect').evaluate((item) => {
      const key = item.querySelector('.ticket-item-top > .mono');
      const title = item.querySelector('.ticket-summary');

      return {
        wholeKey: !!key && key.scrollWidth <= key.clientWidth,
        title: title?.getBoundingClientRect().width ?? 0,
      };
    });

    // A normal sidebar shows the whole key; at its narrowest the title keeps room to read.
    if (width === 320) expect(sizes.wholeKey).toBe(true);

    expect(sizes.title).toBeGreaterThan(40);
  });

test('an orchestrator on another instance folds its runs under its row, and the one here opens here', async ({
  page,
  openFixture,
}) => {
  const asked: string[] = [];

  // Asked right before opening a run there, which isn't answering.
  await fakeBackend(page, (request) => {
    const url = new URL(request.url);

    if (url.pathname !== '/api/instances/status') return undefined;

    asked.push(url.searchParams.get('url') ?? '');

    return Response.json({ online: false });
  });
  await openFixture(new URL('./PriorityList.fixture.tsx', import.meta.url), { search: '?runs' });

  const orchestrator = row(page, 'Split this into two conversations');
  const pill = orchestrator.getByRole('button', { name: '3 runs' });

  // Still working itself, it waits on the owner for its run, so it's in Needs you, naming the run.
  await expect(
    page.getByRole('grid', { name: 'Needs you' }).getByRole('row', { name: /^Split this/ }),
  ).toBeVisible();
  await expect(
    orchestrator.getByRole('img', { name: /^Note from this Mac on MacBook asks a question/ }),
  ).toBeVisible();

  // It's on Studio, so it ends with Studio's mark, before its runs.
  await expect(
    orchestrator.locator('.row-trailing > :is(.instance-mark, button)').first(),
  ).toHaveAttribute('aria-label', 'On Studio');

  // A run waits on the owner, so the runs show; the one here has no row of its own besides.
  await expect(pill).toHaveAttribute('aria-expanded', 'true');
  await expect(page.locator('.run-row')).toHaveText([
    /Note from Studio/,
    /Note from nowhere/,
    /Note from this Mac/,
  ]);

  // A run on an instance that isn't linked here opens nothing; one on Studio asks Studio first.
  await row(page, 'Note from nowhere').click();
  await row(page, 'Note from Studio').click();
  await expect.poll(() => asked).toEqual(['https://studio.example.test']);
  await expect(row(page, 'Note from this Mac')).toHaveCount(1);
  await expect(
    row(page, 'Note from Studio')
      .getByRole('img', { name: 'On Studio' })
      .locator('.instance-badge'),
  ).toBeVisible();
  await expect(row(page, 'Note from Studio').getByRole('status')).toHaveText(
    "Studio isn't answering.",
  );

  await row(page, 'Note from this Mac').click();
  await expect(page.getByRole('status', { name: 'Opened' })).toHaveText('chat-on-mac');

  await pill.click();
  await expect(page.locator('.run-row')).toHaveCount(0);
});

// The parent row's title, whether its mark shows the short name, and its key slot.
const parentRow = (page: Page, text: string) =>
  row(page, text).evaluate((item) => {
    const mark = item.querySelector('.instance-mark > .instance-badge');

    return {
      key: item.querySelector('.ticket-item-top > .mono')?.textContent ?? null,
      badge: mark instanceof HTMLElement && mark.offsetWidth > 0,
      title: item.querySelector('.ticket-summary')?.getBoundingClientRect().width ?? 0,
    };
  });

for (const width of [320, 390])
  test(`a chat on another instance that took on stages shows no id, and its mark keeps its badge at ${width}px`, async ({
    page,
    openFixture,
  }) => {
    await openFixture(new URL('./PriorityList.fixture.tsx', import.meta.url), {
      search: `?runs&cards=compact&width=${width}`,
    });

    const orchestrator = row(page, 'Split this into two conversations');

    await expect(orchestrator.getByRole('button', { name: '3 runs' })).toBeVisible();
    await expect(orchestrator).not.toContainText('chat-');

    const sizes = await parentRow(page, 'Split this into two conversations');

    expect(sizes.key).toBeNull();
    expect(sizes.badge).toBe(true);
    expect(sizes.title).toBeGreaterThan(40);
    await expect(orchestrator.getByRole('img', { name: 'On Studio' }).locator('.mono')).toHaveCount(
      0,
    );
  });

test("a local task's row shows nothing in the key slot, and its runs on Studio show Studio's badge", async ({
  page,
  openFixture,
}) => {
  await openFixture(new URL('./PriorityList.fixture.tsx', import.meta.url), {
    search: '?local&cards=compact&width=320',
  });

  const task = row(page, 'Check the staging deploy');

  await expect(task).toBeVisible();
  await expect(task).not.toContainText('Local task');
  expect((await parentRow(page, 'Check the staging deploy')).key).toBeNull();
  // A screen reader still hears what it is.
  await expect(
    page.getByRole('row', { name: /^Local task, Check the staging deploy/ }),
  ).toHaveCount(1);
  await expect(
    row(page, 'Note from Studio')
      .getByRole('img', { name: 'On Studio' })
      .locator('.instance-badge'),
  ).toBeVisible();
});

test("a ticket on another instance with runs keeps its mark's badge in a normal sidebar", async ({
  page,
  openFixture,
}) => {
  await openFixture(new URL('./PriorityList.fixture.tsx', import.meta.url), {
    search: '?runs&cards=compact&width=400',
  });

  const sizes = await parentRow(page, 'Approve the payments provider');

  expect(sizes.key).toBe('TEST-1042');
  expect(sizes.badge).toBe(true);
  expect(sizes.title).toBeGreaterThan(40);
});

test("a narrow ticket on another instance keeps its key and ends with the instance's badge alone, then its runs", async ({
  page,
  openFixture,
}) => {
  await openFixture(new URL('./PriorityList.fixture.tsx', import.meta.url), {
    search: '?runs&cards=compact&width=320',
  });

  const ticket = row(page, 'Approve the payments provider');

  await expect(ticket.locator('.ticket-item-top > .mono')).toHaveText('TEST-1042');
  await expect(ticket.getByRole('button', { name: '1 run' })).toBeVisible();

  const sizes = await ticket.evaluate((item) => {
    const box = (selector: string) => item.querySelector(selector)?.getBoundingClientRect();
    const key = item.querySelector('.ticket-item-top > .mono');
    const mark = box('.instance-mark');
    const pill = box('.run-fold-pill');

    return {
      wholeKey: !!key && key.scrollWidth <= key.clientWidth,
      title: box('.ticket-summary')?.width ?? 0,
      markBeforePill: !!mark && !!pill && mark.right <= pill.left,
      badgeOnly: item.querySelector('.instance-mark')?.getBoundingClientRect().width === 20,
      inside: !!pill && pill.right <= item.getBoundingClientRect().right + 1,
    };
  });

  expect(sizes.wholeKey).toBe(true);
  expect(sizes.markBeforePill).toBe(true);
  expect(sizes.inside).toBe(true);
  // With a key and runs too in a narrow row, the mark keeps only its badge so the title stays readable.
  expect(sizes.badgeOnly).toBe(true);
  await expect(ticket.getByRole('img', { name: 'On Studio' })).toHaveAttribute('title', 'Studio');
  expect(sizes.title).toBeGreaterThan(40);
});

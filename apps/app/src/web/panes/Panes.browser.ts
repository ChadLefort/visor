import type { Page } from '@playwright/test';
import { expect, fakeBackend, test } from '@visor/testing/browser/browser.fixture';
import type { OpenFixture } from '@visor/testing/browser/browser.fixture';

const FIXTURE = new URL('./Panes.fixture.tsx', import.meta.url);

const pane = (page: Page, name: string) => page.getByRole('group', { name, exact: true });

const link = (page: Page, name: string) =>
  page.getByRole('navigation', { name: 'Workspace views' }).getByRole('link', { name });

const inside = (page: Page, name: string) =>
  expect(pane(page, name).locator(':focus')).toHaveCount(1);

const openSplit = async (page: Page, openFixture: OpenFixture) => {
  await fakeBackend(page, () => Response.json({ error: 'Not in this fixture.' }, { status: 404 }));
  await openFixture(FIXTURE, { path: '/todos' });
  await page.getByRole('textbox', { name: 'Todos draft' }).fill('half a thought');
  await page.keyboard.press('ControlOrMeta+Backslash');
  await expect(pane(page, 'New pane, pane 2 of 2')).toBeVisible();
  await link(page, 'Jira').click();
  await expect(pane(page, 'Jira, pane 2 of 2')).toBeVisible();
  await expect(page).toHaveURL(/\/jira$/);
};

test.use({ viewport: { width: 1400, height: 800 } });

test('a split keeps the page, and focus crosses panes by key and by Vim', async ({
  page,
  openFixture,
}) => {
  await openSplit(page, openFixture);

  const draft = page.getByRole('textbox', { name: 'Todos draft' });

  await expect(draft).toHaveValue('half a thought');

  await page.getByRole('button', { name: 'Refresh Jira' }).focus();
  await page.keyboard.press('Control+Alt+ArrowLeft');
  await inside(page, 'Todos, pane 1 of 2');
  await expect(page).toHaveURL(/\/todos$/);
  await page.getByRole('textbox', { name: 'Jira draft' }).fill('the other half');
  await draft.focus();

  await page.evaluate('window.vimMode(true)');
  await page.getByRole('button', { name: 'Refresh Todos' }).focus();
  await page.keyboard.press('Control+l');
  await inside(page, 'Jira, pane 2 of 2');
  await page.keyboard.press('Control+h');
  await inside(page, 'Todos, pane 1 of 2');

  await page.keyboard.press('ControlOrMeta+Shift+D');
  await expect(page.getByRole('group', { name: /, pane \d of/ })).toHaveCount(0);
  await expect(page).toHaveURL(/\/jira$/);
  await expect(page.getByRole('textbox', { name: 'Jira draft' })).toHaveValue('the other half');
});

test('a reload brings the panes back, and another address opens as one page', async ({
  page,
  openFixture,
}) => {
  await openSplit(page, openFixture);
  await page.reload();
  await expect(pane(page, 'Todos, pane 1 of 2')).toBeVisible();
  await expect(pane(page, 'Jira, pane 2 of 2')).toBeVisible();

  await page.goto('/calendar');
  await expect(page.getByRole('heading', { name: 'Calendar' })).toBeVisible();
  await expect(page.getByRole('group', { name: /, pane \d of/ })).toHaveCount(0);
});

test('changing your mind about Settings keeps the panes working', async ({ page, openFixture }) => {
  await openSplit(page, openFixture);

  await link(page, 'Settings').click();
  await page.goBack();
  await link(page, 'Settings').click();
  await link(page, 'Calendar').click();
  await expect(pane(page, 'Calendar, pane 2 of 2')).toBeVisible();
  await page.waitForTimeout(300);
  await link(page, 'Todos').click();
  await expect(pane(page, 'Todos, pane 2 of 2')).toBeVisible();

  await link(page, 'Settings').click();
  await expect(page.getByRole('heading', { name: 'Settings' })).toBeVisible();
  await page.goBack();
  await expect(pane(page, 'Todos, pane 1 of 2')).toBeVisible();
  await expect(pane(page, 'Todos, pane 2 of 2')).toBeVisible();
});

test('keys type into the pane they moved to, and Esc puts the cursor back', async ({
  page,
  openFixture,
}) => {
  await openSplit(page, openFixture);

  const left = pane(page, 'Todos, pane 1 of 2');

  await left.getByRole('heading').click();
  await left.getByRole('heading').click();
  await page.getByRole('textbox', { name: 'Jira draft' }).click();
  await page.keyboard.press('Control+Alt+ArrowLeft');
  await inside(page, 'Todos, pane 1 of 2');

  await page.getByRole('textbox', { name: 'Jira draft' }).click();
  await page.keyboard.press('ControlOrMeta+Shift+D');
  await expect(page.getByRole('group', { name: /, pane \d of/ })).toHaveCount(0);

  const draft = page.getByRole('textbox', { name: 'Todos draft' });

  await draft.click();
  await page.keyboard.press('ControlOrMeta+Backslash');
  await inside(page, 'New pane, pane 2 of 2');
  await page.keyboard.press('Escape');
  await expect(draft).toBeFocused();
});

test('splitting and closing keep the text you were reading, or the end', async ({
  page,
  openFixture,
}) => {
  await fakeBackend(page, () => Response.json({ error: 'Not in this fixture.' }, { status: 404 }));
  await openFixture(FIXTURE, { path: '/calendar' });

  const reader = page.getByTestId('reader');

  const firstLine = () =>
    reader.evaluate((box) => {
      const { top } = box.getBoundingClientRect();
      const lines = [...box.querySelectorAll<HTMLElement>('[data-line]')];

      return Number(lines.find((line) => line.getBoundingClientRect().bottom > top)?.dataset.line);
    });

  const fromEnd = () =>
    reader.evaluate((box) => Math.round(box.scrollHeight - box.clientHeight - box.scrollTop));

  await reader.evaluate((box) => box.scrollTo(0, 3000));

  const line = await firstLine();

  await page.keyboard.press('ControlOrMeta+Backslash');
  await expect(pane(page, 'New pane, pane 2 of 2')).toBeVisible();
  expect(await firstLine()).toBe(line);
  await page.keyboard.press('Escape');
  await expect(page.getByRole('group', { name: /, pane \d of/ })).toHaveCount(0);
  expect(await firstLine()).toBe(line);

  await reader.evaluate((box) => box.scrollTo(0, box.scrollHeight));
  await page.keyboard.press('ControlOrMeta+Backslash');
  await expect(pane(page, 'New pane, pane 2 of 2')).toBeVisible();
  expect(await fromEnd()).toBe(0);
  await page.keyboard.press('Escape');
  await expect(page.getByRole('group', { name: /, pane \d of/ })).toHaveCount(0);
  expect(await fromEnd()).toBe(0);
});

test('a dialog keeps its text from the keys that would close its pane', async ({
  page,
  openFixture,
}) => {
  await openSplit(page, openFixture);
  await link(page, 'Calendar').click();
  await page.getByRole('button', { name: 'Edit' }).click();

  const title = page.getByRole('textbox', { name: 'Edit title' });

  await title.fill('typed');
  await page.keyboard.press('ControlOrMeta+Shift+D');
  await page.keyboard.press('ControlOrMeta+Backslash');
  await expect(title).toHaveValue('typed');
  await page.keyboard.press('Escape');
  await expect(page.getByRole('group', { name: /, pane \d of 2/ })).toHaveCount(2);
});

test('parts named alike stay apart in two panes showing the same page', async ({
  page,
  openFixture,
}) => {
  await openSplit(page, openFixture);
  await link(page, 'Todos').click();
  await expect(pane(page, 'Todos, pane 2 of 2')).toBeVisible();

  await page.evaluate('window.vimMode(true)');
  await pane(page, 'Todos, pane 1 of 2').getByRole('button', { name: 'Refresh Todos' }).focus();
  await page.keyboard.press('Control+l');
  await inside(page, 'Todos, pane 2 of 2');
});

test('Back undoes the last page change, in whichever pane it was', async ({
  page,
  openFixture,
}) => {
  await openSplit(page, openFixture);
  await link(page, 'Todos').click();
  await expect(pane(page, 'Todos, pane 2 of 2')).toBeVisible();

  await pane(page, 'Todos, pane 1 of 2').getByRole('button', { name: 'Refresh Todos' }).click();
  await page.goBack();

  await expect(pane(page, 'Jira, pane 2 of 2')).toBeVisible();
  await expect(pane(page, 'Jira, pane 2 of 2').locator('#main-content')).toBeVisible();
  await expect(page).toHaveURL(/\/jira$/);
  await expect(page.getByRole('textbox', { name: 'Todos draft' })).toHaveValue('half a thought');
});

test('a dragged link can be dropped only when a pane can show its page', async ({
  page,
  openFixture,
}) => {
  await openSplit(page, openFixture);

  const zone = page.locator('.pane-drop-zone');

  const carry = async (name: string) => {
    await link(page, name).hover();
    await page.mouse.down();
    await page.mouse.move(1000, 400, { steps: 5 });
    await page.mouse.move(1080, 400, { steps: 5 });
  };

  await carry('Calendar');
  await expect(zone).toBeVisible();
  await page.mouse.up();
  await expect(pane(page, 'Calendar, pane 2 of 2')).toBeVisible();

  await carry('Settings');
  await page.waitForTimeout(300);
  await expect(zone).toHaveCount(0);
  await page.mouse.up();
  await expect(pane(page, 'Calendar, pane 2 of 2')).toBeVisible();
});

test('a page that ends early still takes a drop at the bottom of the window', async ({
  page,
  openFixture,
}) => {
  await fakeBackend(page, () => Response.json({ error: 'Not in this fixture.' }, { status: 404 }));
  await openFixture(FIXTURE, { path: '/todos' });
  await link(page, 'Calendar').hover();
  await page.mouse.down();
  // oxlint-disable-next-line visor/comments -- the first drag loads the zones, and a still mouse sends no more here
  await expect(async () => {
    await page.mouse.move(1000, 700, { steps: 2 });
    await page.mouse.move(1000, 760, { steps: 2 });
    await expect(page.locator('.pane-drop-zone')).toBeVisible({ timeout: 200 });
  }).toPass();
  await page.mouse.up();
  await expect(pane(page, 'Todos, pane 1 of 2')).toBeVisible();
  await expect(pane(page, 'Calendar, pane 2 of 2')).toBeVisible();
});

test('a phone-width window shows only the page pane, and widening brings the rest back', async ({
  page,
  openFixture,
}) => {
  await openSplit(page, openFixture);

  await page.setViewportSize({ width: 390, height: 800 });
  await expect(page.getByRole('heading', { name: 'Jira' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Todos' })).toBeHidden();
  await expect(page.getByRole('group', { name: /, pane \d of/ })).toHaveCount(0);

  await page.setViewportSize({ width: 1400, height: 800 });
  await expect(pane(page, 'Todos, pane 1 of 2')).toBeVisible();
  await expect(pane(page, 'Jira, pane 2 of 2')).toBeVisible();
  await expect(page.getByRole('textbox', { name: 'Todos draft' })).toHaveValue('half a thought');
});

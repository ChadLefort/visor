import type { Locator, Page } from '@playwright/test';
import { moveTouches } from '@visor/testing/browser/browser-touch.fixture';
import { expect, fakeBackend, test } from '@visor/testing/browser/browser.fixture';
import type { OpenFixture } from '@visor/testing/browser/browser.fixture';

import { rexNewWindow, rexSessions } from '~/web/rex/sessions/rex-sessions.fixture';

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

test('a pane’s header changes what it shows, and Esc leaves it as it was', async ({
  page,
  openFixture,
}) => {
  await openSplit(page, openFixture);

  const jira = pane(page, 'Jira, pane 2 of 2');

  await jira.getByRole('button', { name: 'Change what’s here' }).click();
  await page.keyboard.press('Escape');
  await expect(jira).toBeVisible();

  await jira.getByRole('button', { name: 'Change what’s here' }).click();
  await link(page, 'Calendar').click();
  await expect(pane(page, 'Calendar, pane 2 of 2')).toBeVisible();
  await expect(pane(page, 'Todos, pane 1 of 2')).toBeVisible();
});

test('a new pane’s arrow keys move by row, and Enter opens the lit choice', async ({
  page,
  openFixture,
}) => {
  await openSplit(page, openFixture);
  await pane(page, 'Jira, pane 2 of 2').getByRole('button', { name: 'Change what’s here' }).click();

  const lit = page.locator('.pane-picker [role=option][data-focused]');

  await expect(lit).toHaveText(/^New chat/);

  const start = await lit.boundingBox();

  await page.keyboard.press('ArrowDown');
  await expect(lit).not.toHaveText(/^New chat/);

  const below = await lit.boundingBox();

  expect(below?.x).toBe(start?.x);
  expect(below?.y).toBeGreaterThan(start?.y ?? 0);

  await page.keyboard.press('ArrowUp');
  await page.keyboard.press('ArrowRight');
  await expect(lit).toHaveText(/^Terminal/);

  await page.keyboard.type('calen');
  await expect(lit).toHaveText('Calendar');
  await page.keyboard.press('Enter');
  await expect(pane(page, 'Calendar, pane 2 of 2')).toBeVisible();
});

test('every place in the picker has a number key, and the rest are found by typing', async ({
  page,
  openFixture,
}) => {
  await openSplit(page, openFixture);
  await pane(page, 'Jira, pane 2 of 2').getByRole('button', { name: 'Change what’s here' }).click();

  const tiles = page.locator('.pane-picker-tiles [role=option]');

  await expect(tiles.locator('kbd')).toHaveText(['1', '2', '3', '4', '5', '6', '7', '8', '9', '0']);
  await expect(tiles).toHaveCount(10);
  await expect(tiles.filter({ hasText: 'Usage' })).toHaveCount(0);

  await page.keyboard.type('usage');
  await expect(page.locator('.pane-picker [role=option]').first()).toHaveText('Usage');
});

test('Cancel leaves a pane as it was', async ({ page, openFixture }) => {
  await openSplit(page, openFixture);

  const jira = pane(page, 'Jira, pane 2 of 2');

  await jira.getByRole('button', { name: 'Change what’s here' }).click();
  await jira.getByRole('button', { name: /^Cancel/ }).click();
  await expect(jira.getByRole('listbox', { name: 'Pane contents' })).toHaveCount(0);
  await expect(jira.getByRole('textbox', { name: 'Jira draft' })).toBeVisible();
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

const tab = (page: Page, name: string) => page.getByRole('radio', { name, exact: true });

const openTab = async (page: Page, name: string) => {
  await page.keyboard.press('ControlOrMeta+Alt+t');
  await expect(pane(page, 'New pane, pane 1 of 1')).toBeVisible();
  await link(page, name).click();
  await expect(pane(page, `${name}, pane 1 of 1`)).toBeVisible();
};

test('a tab keeps its panes and what you typed, also across a reload', async ({
  page,
  openFixture,
}) => {
  await openSplit(page, openFixture);
  await openTab(page, 'Calendar');
  await expect(page).toHaveURL(/\/calendar$/);
  await expect(pane(page, 'Todos, pane 1 of 2')).toBeHidden();

  await page.keyboard.press('Control+Alt+1');
  await expect(tab(page, '1 Todos +1')).toBeChecked();
  await inside(page, 'Jira, pane 2 of 2');
  await expect(page).toHaveURL(/\/jira$/);
  await expect(page.getByRole('textbox', { name: 'Todos draft' })).toHaveValue('half a thought');

  await page.reload();
  await expect(tab(page, '1 Todos +1')).toBeChecked();
  await expect(pane(page, 'Todos, pane 1 of 2')).toBeVisible();
  await tab(page, '2 Calendar').click();
  await expect(pane(page, 'Calendar, pane 1 of 1')).toBeVisible();

  await page.keyboard.press('ControlOrMeta+Shift+D');
  await expect(page.getByRole('radiogroup', { name: 'Tabs' })).toHaveCount(0);
  await expect(pane(page, 'Jira, pane 2 of 2')).toBeVisible();
});

test('the + opens a pane, and Esc in a new tab goes back to the one before', async ({
  page,
  openFixture,
}) => {
  await fakeBackend(page, () => Response.json({ error: 'Not in this fixture.' }, { status: 404 }));
  await openFixture(FIXTURE, { path: '/todos' });
  await page.getByRole('button', { name: 'New pane' }).click();
  await expect(pane(page, 'New pane, pane 2 of 2')).toBeVisible();
  await link(page, 'Jira').click();

  const draft = page.getByRole('textbox', { name: 'Jira draft' });

  await draft.fill('kept');
  await page.keyboard.press('ControlOrMeta+Alt+t');
  await inside(page, 'New pane, pane 1 of 1');
  await page.keyboard.press('Escape');
  await expect(draft).toBeFocused();
  await expect(draft).toHaveValue('kept');
});

test('a double-click names a tab, and a drag puts it elsewhere', async ({ page, openFixture }) => {
  await openSplit(page, openFixture);
  await openTab(page, 'Calendar');

  await tab(page, '1 Todos +1').dblclick();
  await page.getByRole('textbox', { name: 'Tab name' }).fill('Plans');
  await page.keyboard.press('Enter');
  await expect(tab(page, '1 Plans +1')).toBeChecked();
  await inside(page, 'Jira, pane 2 of 2');

  await tab(page, '2 Calendar').dblclick();
  await page.getByRole('textbox', { name: 'Tab name' }).fill('Meetings');
  await page.keyboard.press('Escape');
  await expect(tab(page, '2 Calendar')).toBeChecked();
  await tab(page, '2 Calendar').dblclick();
  await page.getByRole('textbox', { name: 'Tab name' }).fill('Meetings');
  await page.getByRole('textbox', { name: 'Calendar draft' }).click();
  await expect(tab(page, '2 Meetings')).toBeVisible();

  const [from, to] = await Promise.all([
    tab(page, '1 Plans +1').boundingBox(),
    tab(page, '2 Meetings').boundingBox(),
  ]);

  if (!from || !to) throw new Error('No tabs.');

  await page.mouse.move(from.x + 10, from.y + 10);
  await page.mouse.down();
  await page.mouse.move(to.x + to.width - 5, to.y + 10, { steps: 8 });
  await page.mouse.up();
  await expect(tab(page, '1 Meetings')).toBeVisible();
  await expect(tab(page, '2 Plans +1')).toBeVisible();
});

test('a tab closes from its ✕ or with the middle button, and comes back', async ({
  page,
  openFixture,
}) => {
  await openSplit(page, openFixture);
  await openTab(page, 'Calendar');

  await tab(page, '1 Todos +1').hover();
  await page.getByRole('button', { name: 'Close tab' }).click();
  await expect(page.getByRole('radiogroup', { name: 'Tabs' })).toHaveCount(0);
  await expect(page).toHaveURL(/\/calendar$/);

  await page.keyboard.press('ControlOrMeta+Shift+U');
  await expect(tab(page, '1 Todos +1')).toBeChecked();
  await tab(page, '1 Todos +1').click({ button: 'middle' });
  await expect(page.getByRole('radiogroup', { name: 'Tabs' })).toHaveCount(0);
  await expect(page.getByRole('heading', { name: 'Calendar' })).toBeVisible();

  await openTab(page, 'Jira');
  await openTab(page, 'Todos');
  await tab(page, '1 Calendar').hover();
  await page.getByRole('button', { name: 'Close tab' }).dblclick();
  await expect(tab(page, '1 Calendar')).toHaveCount(0);
  await expect(page.getByRole('textbox', { name: 'Tab name' })).toHaveCount(0);
});

test('Vim’s pane keys leave a terminal, which gets them when nothing is that way', async ({
  page,
  openFixture,
}) => {
  const shell = { id: 'pane-0123456789abcdef', folder: '/repo' };

  await fakeBackend(page, (request) =>
    request.method === 'POST' && new URL(request.url).pathname === '/api/terminals/panes'
      ? Response.json(shell)
      : Response.json({ error: 'Not in this fixture.' }, { status: 404 }),
  );
  await openFixture(FIXTURE, { path: '/todos' });
  await page.evaluate('window.vimMode(true)');
  await page.keyboard.press('ControlOrMeta+Backslash');
  await page.getByRole('option', { name: /^Terminal/ }).click();
  await inside(page, 'Terminal, pane 2 of 2');

  const terminal = page.locator('[data-terminal-host]');

  await terminal.evaluate((element: HTMLElement) => {
    element.addEventListener('keydown', ({ key }) => {
      if (key !== 'Control') element.dataset.heard = `${element.dataset.heard ?? ''}${key}`;
    });
  });

  for (const key of ['l', 'k', 'j']) await page.keyboard.press(`Control+${key}`);

  await expect(terminal).toBeFocused();
  await page.keyboard.press('Control+h');
  await inside(page, 'Todos, pane 1 of 2');
  await page.keyboard.press('Control+l');
  await expect(terminal).toBeFocused();
  await expect(terminal).toHaveAttribute('data-heard', 'lkj');
});

test('a terminal no pane shows is on the new pane screen, until a pane takes it', async ({
  page,
  openFixture,
}) => {
  const shell = { id: 'pane-0123456789abcdef', folder: '/repos/bookshop', busy: true };

  const shells = [
    { ...shell, program: 'vim', attached: false },
    { ...shell, id: 'pane-fedcba9876543210', program: 'top', attached: true },
  ];

  await fakeBackend(page, (request) =>
    new URL(request.url).pathname === '/api/terminals/panes'
      ? Response.json({ shells })
      : Response.json({ error: 'Not in this fixture.' }, { status: 404 }),
  );
  await openFixture(FIXTURE, { path: '/todos' });
  await page.keyboard.press('ControlOrMeta+Backslash');

  const detached = page.getByRole('group', { name: 'Detached terminals' }).getByRole('option');

  await expect(detached).toHaveText(['vimbookshop']);
  await detached.click();
  await inside(page, 'Terminal, pane 2 of 2');

  await page.getByRole('button', { name: 'New pane' }).click();
  await expect(pane(page, 'New pane, pane 3 of 3')).toBeVisible();
  await expect(detached).toHaveCount(0);
});

test('a Rex window opens in a pane, keys walk its splits, and it is back after a reload until Rex closes it', async ({
  page,
  openFixture,
}) => {
  let sessions = rexSessions('build');

  await fakeBackend(page, (request) =>
    new URL(request.url).pathname === '/api/rex/sessions'
      ? Response.json(sessions)
      : Response.json({ error: 'Not in this fixture.' }, { status: 404 }),
  );
  await openFixture(FIXTURE, { path: '/todos' });
  await page.keyboard.press('ControlOrMeta+Backslash');
  await page.getByRole('option', { name: /^build/ }).click();

  const rex = pane(page, 'Rex, pane 2 of 2');
  const terminal = (name: string) => pane(page, name).locator('[data-terminal-host]');

  await expect(terminal('server')).toBeFocused();
  await expect(rex.getByRole('img', { name: 'Needs you' })).toHaveCount(2);

  await page.keyboard.press('Control+Alt+ArrowRight');
  await expect(terminal('tests')).toBeFocused();
  await page.keyboard.press('Control+Alt+ArrowLeft');
  await expect(terminal('server')).toBeFocused();
  await page.keyboard.press('Control+Alt+ArrowLeft');
  await inside(page, 'Todos, pane 1 of 2');

  await page.evaluate('window.vimMode(true)');
  await page.keyboard.press('Control+l');
  await expect(terminal('server')).toBeFocused();
  await page.keyboard.press('Control+l');
  await expect(terminal('tests')).toBeFocused();

  await page.reload();
  await expect(terminal('tests')).toBeVisible();

  sessions = { ...rexSessions(), available: false };
  await page.reload();
  await expect(rex.getByRole('heading', { name: "Rex isn't running" })).toBeVisible();

  sessions = rexSessions();
  await rex.getByRole('button', { name: 'Try again' }).click();
  await expect(rex.getByRole('heading', { name: 'This Rex window closed' })).toBeVisible();
  await rex.getByRole('button', { name: 'Pick something else' }).click();
  await rex.getByRole('option', { name: /^Calendar/ }).click();
  await expect(pane(page, 'Calendar, pane 2 of 2')).toBeVisible();
});

test('pressing New window twice makes one, and the pane shows it', async ({
  page,
  openFixture,
}) => {
  let made = 0;

  await fakeBackend(page, (request) => {
    const { pathname } = new URL(request.url);

    if (pathname === '/api/rex/sessions') {
      return Response.json(made ? rexSessions('build', 'made') : rexSessions('build'));
    }

    if (!pathname.endsWith('/actions')) {
      return Response.json({ error: 'Not in this fixture.' }, { status: 404 });
    }

    made += 1;

    return Response.json(rexNewWindow);
  });
  await openFixture(FIXTURE, { path: '/todos' });
  await page.keyboard.press('ControlOrMeta+Backslash');
  await page.getByRole('option', { name: 'New window' }).dblclick();
  await expect(pane(page, 'shell').locator('[data-terminal-host]')).toBeFocused();
  await expect(page.getByText('aperture › made here')).toBeVisible();
  expect(made).toBe(1);
});

test('a chat counts as in view, and as read, only while its tab is in front', async ({
  page,
  openFixture,
}) => {
  const read: unknown[] = [];
  const viewed = new Map<string, string | undefined>();

  await fakeBackend(page, async (request) => {
    const { pathname } = new URL(request.url);

    if (pathname === '/api/push/presence') {
      const { page: id, conversation } = await request.json();

      viewed.set(id, conversation);

      return Response.json({ ok: true });
    }

    if (pathname === '/api/conversations/seen') {
      const view = await request.json();

      read.push(view);

      return Response.json({ ...view, viewed: true });
    }

    return Response.json({ error: 'Not in this fixture.' }, { status: 404 });
  });

  const inView = () => [...viewed.values()].filter(Boolean);

  await openFixture(FIXTURE, { path: '/usage' });
  await expect.poll(() => read.length).toBe(1);
  await page.keyboard.press('ControlOrMeta+Backslash');
  await link(page, 'First chat').click();
  await expect.poll(inView).toEqual(['chat-a']);

  await openTab(page, 'Calendar');
  await expect.poll(inView).toEqual([]);

  await page.reload();
  await expect(pane(page, 'Calendar, pane 1 of 1')).toBeVisible();
  await page.waitForTimeout(500);
  expect(inView()).toEqual([]);
  expect(read).toHaveLength(1);

  await page.keyboard.press('Control+Alt+1');
  await expect.poll(inView).toEqual(['chat-a']);
  await expect.poll(() => read.length).toBe(2);

  await page.keyboard.press('ControlOrMeta+Shift+D');
  await expect.poll(inView).toEqual([]);
});

test('a pane dropped on a tab lands there, and a held one opens the tab first', async ({
  page,
  openFixture,
}) => {
  await openSplit(page, openFixture);
  await openTab(page, 'Calendar');
  await tab(page, '1 Todos +1').click();

  const carry = async (name: string, to: Locator) => {
    const [header, end] = await Promise.all([
      pane(page, name).locator('.pane-header').boundingBox(),
      to.boundingBox(),
    ]);

    if (!header || !end) throw new Error('Nothing to carry.');

    await page.mouse.move(header.x + 40, header.y + 10);
    await page.mouse.down();
    await page.mouse.move(end.x + end.width / 2, end.y + end.height / 2, { steps: 8 });
  };

  await carry('Jira, pane 2 of 2', tab(page, '2 Calendar'));
  await page.mouse.up();
  await expect(tab(page, '2 Calendar +1')).toBeChecked();
  await expect(pane(page, 'Jira, pane 2 of 2')).toBeVisible();

  await carry('Jira, pane 2 of 2', tab(page, '1 Todos'));
  await expect(pane(page, 'Todos, pane 1 of 1')).toBeVisible();
  await page.mouse.move(400, 500, { steps: 4 });
  await page.mouse.up();
  await expect(tab(page, '1 Todos +1')).toBeChecked();
  await expect(tab(page, '2 Calendar')).toBeVisible();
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

  await page.setViewportSize({ width: 390, height: 800 });
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Jira' })).toBeVisible();
  await expect(page.getByRole('group', { name: /, pane \d of/ })).toHaveCount(0);

  await page.setViewportSize({ width: 1400, height: 800 });
  await expect(pane(page, 'Todos, pane 1 of 2')).toBeVisible();
  await expect(pane(page, 'Jira, pane 2 of 2')).toBeVisible();
});

test.describe('with a finger', () => {
  test.use({ hasTouch: true });

  const middle = async (part: Locator) => {
    const { x, y, width, height } = (await part.boundingBox()) ?? {
      x: 0,
      y: 0,
      width: 0,
      height: 0,
    };

    return { x: x + width / 2, y: y + height / 2 };
  };

  test('the divider stays where it is dropped, and a carried pane lands', async ({
    page,
    openFixture,
  }) => {
    await openSplit(page, openFixture);

    const divider = page.getByRole('separator', { name: 'Resize panes' });
    const from = await middle(divider);

    await moveTouches(page, [{ from, to: { x: from.x + 100, y: from.y } }]);
    await expect.poll(async () => Math.round((await middle(divider)).x - from.x)).toBe(100);

    const [jira, todos] = await Promise.all([
      middle(pane(page, 'Jira, pane 2 of 2').locator('.pane-header')),
      middle(pane(page, 'Todos, pane 1 of 2')),
    ]);

    await moveTouches(page, [{ from: jira, to: todos }]);
    await expect(pane(page, 'Jira, pane 1 of 2')).toBeVisible();
    await expect(pane(page, 'Todos, pane 2 of 2')).toBeVisible();
  });
});

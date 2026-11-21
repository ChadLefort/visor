import type { Page } from '@playwright/test';
import { FrameSettingsUpdateSchema } from '@visor/shared/frame';
import { expect, fakeBackend, type OpenFixture, test } from '@visor/testing/browser.fixture';
import * as z from 'zod/mini';

import {
  expectSectionStill,
  openHeldSection,
  openSettingsLayout,
  rememberCounts,
} from '../settings-layout.fixture';
import {
  frameBackend,
  type FrameRefusals,
  frameSetup,
  frameView,
  fullHomeView,
} from './frame-settings-backend.fixture';

type Size = readonly [number, number];

const openFrameSettings = async (
  page: Page,
  openFixture: OpenFixture,
  saved: unknown[],
  size: Size,
  refusals: FrameRefusals = {},
) => {
  await fakeBackend(page, frameBackend(saved, frameView, refusals));
  await openSettingsLayout(page, openFixture, 'frame', ...size);
  await expect(page.getByRole('heading', { name: 'Where it shows' })).toBeVisible();
};

// Edit screens from Settings, Frame, on the Home tab.
const openScreens = async (page: Page, openFixture: OpenFixture, saved: unknown[], size: Size) => {
  await openFrameSettings(page, openFixture, saved, size);
  await page.getByRole('link', { name: 'Edit screens' }).click();
  await expect(page.locator('.se-page')).toBeVisible();
  await tab(page, 'Home').click();

  const grid = page.getByRole('group', { name: 'Cards on the screen' });

  await expect(grid.getByRole('button')).toHaveCount(3);

  return grid;
};

// A tab in the editor's strip.
const tab = (page: Page, name: string) =>
  page.getByRole('grid', { name: 'Tabs, left to right' }).getByRole('row', { name });

// The last save as Visor reads it, and its layout.
const lastSave = (saved: unknown[]) => z.parse(FrameSettingsUpdateSchema, saved.at(-1));
const lastLayout = (saved: unknown[]) => lastSave(saved).layout;

// A card as the last save left it, on any page of its tab.
const savedCard = (saved: unknown[], id: string, tabId = 'home') =>
  lastLayout(saved)
    ?.tabs.find((item) => item.id === tabId)
    ?.pages.flatMap((item) => item.cards)
    .find((item) => item.id === id);

const noSidewaysScroll = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);

test('Settings, Frame shows the wall, where it shows, and saves each choice with Undo', async ({
  page,
  openFixture,
}) => {
  const saved: unknown[] = [];

  await openFrameSettings(page, openFixture, saved, [1290, 900]);

  // The wall now, drawn over a photo from the album.
  await expect(page.locator('.sp-wall .frame-stage')).toHaveAttribute('style', /photos\/photo-1/);
  await expect(page.getByText('On the wall now: photos. A tap shows Today.')).toBeVisible();

  const where = page.locator('[data-setting-id="frame.devices"]');

  await expect(where.getByText('Online, showing photos')).toBeVisible();
  await expect(where.getByText(/^YHK AEEZO · app 2\.0\.2 · paired Nov 11$/)).toBeVisible();
  await expect(where.getByText('Office Voice PE')).toBeVisible();
  await expect(
    page.getByText("To crop around faces, give Visor's Immich key face.read."),
  ).toBeVisible();

  // A choice saves at once, and Undo puts it back.
  await page.locator('.segment', { hasText: 'Shuffled' }).click();
  await expect.poll(() => saved).toEqual([{ photoOrder: 'shuffle' }]);
  await expect(page.getByText('Photos show shuffled.')).toBeVisible();
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect.poll(() => saved).toEqual([{ photoOrder: 'shuffle' }, { photoOrder: 'album' }]);

  // Back to photos after 2 min, and the Screens card says so.
  await page.getByRole('button', { name: /Back to photos after/ }).click();
  await page.getByRole('option', { name: '2 min' }).click();
  await expect.poll(() => lastLayout(saved)?.idleAfter).toBe(120);
  await expect(
    page.getByText('After 2 min without a touch, the frame goes back to photos.'),
  ).toBeVisible();

  // Night's end moves with the keyboard, saving when the key comes up.
  await page.getByRole('slider', { name: 'Night ends' }).focus();
  await page.keyboard.press('ArrowRight');
  await expect.poll(() => saved.at(-1)).toEqual({ night: { start: '22:00', end: '07:15' } });
});

test('Settings, Frame renames a frame in place and keeps Revoke in its menu', async ({
  page,
  openFixture,
}) => {
  const saved: unknown[] = [];

  await openFrameSettings(page, openFixture, saved, [1290, 900]);

  const where = page.locator('[data-setting-id="frame.devices"]');

  await where.getByRole('button', { name: 'Rename Wall frame' }).click();
  await page.getByRole('textbox', { name: 'Frame name' }).fill('Hall');
  await page.keyboard.press('Enter');
  await expect.poll(() => saved).toEqual([{ name: 'Hall' }]);

  // Revoke asks first, then asks Visor to forget that frame, and the frame leaves the list.
  await where.getByRole('button', { name: 'More for Wall frame' }).click();
  await page.getByRole('menuitem', { name: 'Revoke…' }).click();

  const confirm = page.getByRole('alertdialog', { name: 'Revoke Wall frame?' });

  await confirm.getByRole('button', { name: 'Revoke' }).click();
  await expect.poll(() => saved.at(-1)).toEqual({ revoked: frameView.devices[0]?.id });
  await expect(confirm).toBeHidden();
  await expect(where.getByText('YHK AEEZO', { exact: false })).toHaveCount(0);
});

test('a refused change goes back and says why, and offers no Undo', async ({
  page,
  openFixture,
}) => {
  const saved: unknown[] = [];
  const refusals: FrameRefusals = {};

  await openFrameSettings(page, openFixture, saved, [1290, 900], refusals);
  refusals.saves = 'The frame settings are read-only right now.';

  await page.locator('.segment', { hasText: 'Shuffled' }).click();
  await expect(page.getByText("Couldn't save that change to the frame")).toBeVisible();
  await expect(page.getByText('The frame settings are read-only right now.').first()).toBeVisible();
  await expect(page.getByRole('radio', { name: 'In order' })).toBeChecked();
  await expect(page.getByRole('button', { name: 'Undo' })).toHaveCount(0);
  expect(saved).toEqual([]);

  // A revoke the service refuses keeps the dialog open with its reason, and the frame stays.
  const where = page.locator('[data-setting-id="frame.devices"]');

  await where.getByRole('button', { name: 'More for Wall frame' }).click();
  await page.getByRole('menuitem', { name: 'Revoke…' }).click();

  const confirm = page.getByRole('alertdialog', { name: 'Revoke Wall frame?' });

  await confirm.getByRole('button', { name: 'Revoke' }).click();
  await expect(confirm.getByText('The frame settings are read-only right now.')).toBeVisible();
  await expect(where.getByText('Online, showing photos')).toBeVisible();
});

test("the Brightness card sets the frame's levels under where it shows, with Undo", async ({
  page,
  openFixture,
}) => {
  const saved: unknown[] = [];

  await openFrameSettings(page, openFixture, saved, [1290, 900]);

  const card = page.locator('[data-setting-id="frame.brightness"]');
  const own = card.getByRole('switch', { name: "The frame's own by day" });
  const day = card.getByRole('slider', { name: 'By day' });
  const night = card.getByRole('slider', { name: 'At night' });

  // It sits in the column beside the wall, under the frames.
  const [list, box] = await Promise.all([
    page.locator('[data-setting-id="frame.devices"]').boundingBox(),
    card.boundingBox(),
  ]);

  expect(box && list && box.y >= list.y + list.height && Math.abs(box.x - list.x) < 1).toBe(true);

  // The frame keeps its own brightness by day until the owner turns that off.
  await expect(own).toBeChecked();
  await expect(day).toBeDisabled();
  await expect(card.getByText('Auto')).toBeVisible();
  await expect(card.getByText('5%')).toBeVisible();

  await card.getByText("The frame's own by day").click();
  await expect.poll(() => saved).toEqual([{ brightness: { day: 100, night: 5 } }]);
  await expect(day).toBeEnabled();

  // Each level saves once its key comes up.
  await day.focus();
  await page.keyboard.press('ArrowLeft');
  await expect.poll(() => saved.at(-1)).toEqual({ brightness: { day: 99, night: 5 } });
  await expect(card.getByText('99%')).toBeVisible();

  await night.focus();
  await page.keyboard.press('ArrowLeft');
  await expect.poll(() => saved.at(-1)).toEqual({ brightness: { day: 99, night: 4 } });
  await expect(page.getByText('At night the frame is at 4%.')).toBeVisible();

  await page.getByRole('button', { name: 'Undo' }).click();
  await expect.poll(() => saved.at(-1)).toEqual({ brightness: { day: 99, night: 5 } });

  // Back to the frame's own, the day is left out.
  await card.getByText("The frame's own by day").click();
  await expect.poll(() => saved.at(-1)).toEqual({ brightness: { night: 5 } });
  await expect(day).toBeDisabled();
});

test('the Photos card offers Recent photos first, then the albums, and saves the source', async ({
  page,
  openFixture,
}) => {
  const saved: unknown[] = [];

  await openFrameSettings(page, openFixture, saved, [1290, 900]);

  const card = page.locator('[data-setting-id="frame.photos"]');
  const menu = card.getByRole('button', { name: /Show photos from/ });

  await expect(menu).toContainText('Family');
  await expect(card.getByText('214 photos')).toBeVisible();

  await menu.click();
  await expect(page.getByRole('option')).toHaveText(['Recent photos', 'Family', 'No photos']);
  await page.getByRole('option', { name: 'Recent photos' }).click();
  await expect.poll(() => saved).toEqual([{ source: { kind: 'recent' } }]);
  await expect(menu).toContainText('Recent photos');
  await expect(card.getByText('Your last 120')).toBeVisible();
  await expect(page.getByText('The frame shows Recent photos.')).toBeVisible();

  // Undo goes back to the album.
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect.poll(() => saved.at(-1)).toEqual({ source: { kind: 'album', id: 'album-1' } });
  await expect(menu).toContainText('Family');

  await menu.click();
  await page.getByRole('option', { name: 'No photos' }).click();
  await expect.poll(() => saved.at(-1)).toEqual({ source: null });
});

test('Pair a frame shows a setup code and its command, or why it has none', async ({
  page,
  openFixture,
}) => {
  const refusals: FrameRefusals = {};

  await openFrameSettings(page, openFixture, [], [1290, 900], refusals);
  await page.getByRole('button', { name: 'Pair a frame' }).click();

  const dialog = page.getByRole('dialog', { name: 'Pair a frame' });

  await expect(dialog.getByRole('textbox', { name: 'Setup command' })).toHaveValue(
    frameSetup.command,
  );
  await expect(dialog.getByRole('textbox', { name: 'Setup code' })).toHaveValue(frameSetup.setup);
  await expect(
    dialog.getByText("The frame trusts Visor's certificate authority 9A5083F2…59FB"),
  ).toBeVisible();
  await dialog.getByRole('button', { name: 'Done' }).click();
  await expect(dialog).toBeHidden();

  refusals.saves = 'Turn on Share on this network first.';
  await page.getByRole('button', { name: 'Pair a frame' }).click();
  await expect(dialog.getByText('Turn on Share on this network first.')).toBeVisible();
  await expect(dialog.getByRole('textbox', { name: 'Setup command' })).toHaveCount(0);
});

test('Edit screens picks a tab, edits a card and reorders the tabs', async ({
  page,
  openFixture,
}) => {
  const saved: unknown[] = [];
  const grid = await openScreens(page, openFixture, saved, [1290, 700]);

  // The cards draw the owner's own data from the frame's stream.
  await expect(grid.locator('.fc-dial-target')).toHaveText('70');

  // The dial sits under the small cards' header row.
  await expect(grid.locator('.fc[data-look="climate-dial"] .fc-light-head .fc-chip')).toHaveCount(
    1,
  );
  await expect(grid.locator('.fc-light:has(.fc-track)')).toContainText('64%');

  // A small cover has the light's header row, then open, stop and close.
  const desk = grid.locator('.fc-tile[data-domain="cover"]');

  await expect(desk.locator('.fc-light-head')).toContainText('Study deskClosed');
  await expect(desk.locator('.fc-controls > span')).toHaveCount(3);
  await expect(grid.locator('.fc-light .fc-mark')).toHaveCount(5);
  await expect(grid.locator('.fc-step-buttons span')).toHaveText(['10', '30', '50', '75', '100']);

  // Home's area chips sit under the header, and its cards below them, as the frame lays them out.
  await expect(page.locator('.se-center .frame-stage-chips')).toHaveText('AllHomeOffice');

  const [chips, thermostat] = await Promise.all([
    page.locator('.se-center .frame-stage-chips').boundingBox(),
    grid
      .getByRole('button', { name: /^Thermostat/ })
      .locator('.fc')
      .boundingBox(),
  ]);

  expect(thermostat?.y ?? 0).toBeGreaterThan((chips?.y ?? 0) + (chips?.height ?? 0));
  // Entity cards have no room line under their names now; the chips name the rooms.
  await expect(grid.getByRole('button', { name: /^Thermostat/ }).locator('.fc')).not.toContainText(
    'Home',
  );

  // A room's chip icon: Home Assistant's until the owner picks one, and back again.
  const chipsRow = page.locator('.se-center .frame-stage-chips');

  await expect(
    chipsRow.locator(':is(span, button)', { hasText: 'Office' }).locator('svg'),
  ).toHaveCount(1);
  await page.getByRole('button', { name: 'Icon for Home' }).click();

  const iconDialog = page.getByRole('dialog', { name: 'Icon for Home' });

  await iconDialog.getByRole('combobox').fill('sofa');
  await page.getByRole('option', { name: 'Living room, sofa, couch' }).click();
  await expect.poll(() => lastLayout(saved)?.areaIcons).toEqual({ home: 'sofa' });
  // Escape closes the picker once it shows the pick; before, it only takes back what was typed.
  await expect(iconDialog.getByRole('button', { name: 'Remove icon' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(iconDialog).toBeHidden();
  await expect(
    chipsRow.locator(':is(span, button)', { hasText: 'Home' }).locator('svg'),
  ).toHaveCount(1);
  await page.getByRole('button', { name: "Use Home Assistant's" }).click();
  await expect.poll(() => lastLayout(saved)?.areaIcons).toEqual({});
  await expect(page.getByRole('heading', { name: 'Home' })).toBeVisible();
  await expect(page.getByText(/^Tab 2 of 3, with 3 cards/)).toBeVisible();

  // A card moves a cell with the keyboard, and saves.
  await grid.getByRole('button', { name: /^Study desk, 4 by 2 cells at column 7, row 6/ }).focus();
  await page.keyboard.press('ArrowRight');
  await expect.poll(() => saved.length).toBe(3);

  // Picking the lights shows their panel, with quick brightness.
  await grid.getByRole('button', { name: /^Office lights/ }).click();
  await expect(page.getByText('Quick brightness')).toBeVisible();
  await page.getByRole('textbox', { name: 'second step, percent' }).fill('25');
  await page.keyboard.press('Tab');
  await expect.poll(() => savedCard(saved, 'lights')?.steps).toEqual([10, 25, 50, 75, 100]);

  // A camera from Devices becomes a card and is picked.
  await page.locator('.segment', { hasText: 'Devices' }).click();
  // The picker shows a short name when Home Assistant's names give one.
  await expect(page.getByRole('option', { name: /^Temperature/ }).first()).toBeVisible();
  await page.getByRole('option', { name: /Front door/ }).click();
  await expect(grid.getByRole('button')).toHaveCount(4);
  await expect(
    page.getByRole('checkbox', { name: 'Fill the frame when the doorbell rings' }),
  ).toBeChecked();

  // The strip's pill shows the idle timeout and changes it.
  const pill = page.locator('.se-strip').getByRole('button', { name: /Back to photos after/ });

  await expect(pill).toHaveText('1 min without a touch: back to photos');
  await pill.click();
  await page.getByRole('option', { name: 'Never' }).click();
  await expect(pill).toHaveText('Stays on the dashboard');
  await expect.poll(() => lastLayout(saved)?.idleAfter).toBe(0);

  // Weather moves before Today by dragging it there.
  await tab(page, 'Weather').dragTo(tab(page, 'Today'), { targetPosition: { x: 4, y: 30 } });
  await expect
    .poll(() => lastLayout(saved)?.tabs.map((item) => item.id))
    .toEqual(['weather', 'today', 'home']);
});

for (const size of [
  [1290, 700],
  [1440, 900],
  [1920, 1080],
] as const)
  test(`Settings, Frame and Edit screens fit a ${size.join(' by ')} window`, async ({
    page,
    openFixture,
  }) => {
    await openFrameSettings(page, openFixture, [], size);
    expect(await noSidewaysScroll(page)).toBe(true);

    // Where it shows sits beside the wall, as on the board.
    const [wall, where] = await Promise.all([
      page.locator('.sp-wall').boundingBox(),
      page.locator('.sp-where-list').boundingBox(),
    ]);

    expect(where?.x ?? 0).toBeGreaterThan((wall?.x ?? 0) + (wall?.width ?? 0));
    // The wall takes the larger share of the row, and the list beside it keeps room to read.
    expect(wall?.width ?? 0).toBeGreaterThan(where?.width ?? 0);
    expect(where?.width ?? 0).toBeGreaterThanOrEqual(380);

    // The wall stays 16:10.
    const screen = await page.locator('.sp-wall .frame-stage').boundingBox();

    expect(Math.round(((screen?.width ?? 0) / (screen?.height ?? 1)) * 10)).toBe(16);

    // The cards span the same width as the row above them.
    const [row, night] = await Promise.all([
      page.locator('.sp-now-row').boundingBox(),
      page.locator('.sp-night').boundingBox(),
    ]);

    const edge = (box: { x: number; width: number } | null) => (box?.x ?? 0) + (box?.width ?? 0);

    expect(Math.abs(edge(night) - edge(row))).toBeLessThan(2);
    // Two cards across fill the row unless the page is narrow enough to stack them.
    expect(
      Math.abs(edge(await page.locator('.sp-card').nth(1).boundingBox()) - edge(row)),
    ).toBeLessThan(2);
    await page.getByRole('link', { name: 'Edit screens' }).click();
    await tab(page, 'Home').click();

    const grid = page.getByRole('group', { name: 'Cards on the screen' });

    await expect(grid.getByRole('button')).toHaveCount(3);

    const stage = await page.locator('.se-center .frame-stage').boundingBox();

    expect(Math.round(((stage?.width ?? 0) / (stage?.height ?? 1)) * 10)).toBe(16);
    expect(await noSidewaysScroll(page)).toBe(true);
  });

test("the Photos screen sets the cards' panels, previewed as they move", async ({
  page,
  openFixture,
}) => {
  const saved: unknown[] = [];

  await openScreens(page, openFixture, saved, [1290, 900]);
  await page.getByRole('button', { name: 'Photos', exact: true }).click();

  const stage = page.locator('.se-center .frame-stage');
  const opacity = page.getByRole('slider', { name: 'Card opacity' });
  const blur = page.getByRole('slider', { name: 'Blur behind the cards' });

  // Today's look: 74% and no blur.
  await expect(opacity).toHaveValue('74');
  await expect(blur).toHaveValue('0');
  await expect(stage).not.toHaveAttribute('data-blur');

  // A step with the keys saves at once, and the preview follows.
  await opacity.focus();
  await page.keyboard.press('ArrowLeft');
  await expect.poll(() => lastLayout(saved)?.panelOpacity).toBe(73);
  await expect(page.getByText('The cards over the photos are 73% opaque.')).toBeVisible();
  await expect(stage).toHaveAttribute('style', /--fc-panel-opacity: 73%/);

  await blur.focus();
  await page.keyboard.press('End');
  await expect.poll(() => lastLayout(saved)?.panelBlur).toBe(24);
  await expect(stage).toHaveAttribute('data-blur', '');
  await expect(stage).toHaveAttribute('style', /--fc-panel-blur: 24px/);

  // What it saves is a layout Visor takes.
  for (const update of saved)
    expect(z.safeParse(FrameSettingsUpdateSchema, update).success).toBe(true);
});

test("a vacuum's card shows its routines, or its buttons when picked", async ({
  page,
  openFixture,
}) => {
  const saved: unknown[] = [];
  const grid = await openScreens(page, openFixture, saved, [1290, 700]);

  await page.locator('.segment', { hasText: 'Devices' }).click();
  await page.getByRole('option', { name: /^Scooter/ }).click();

  const card = grid.locator('.fc-tile[data-domain="vacuum"]');

  await expect(card.locator('.fc-routines .fc-action')).toHaveText(['After Lunch', 'Feeding Area']);

  const vacuum = () =>
    lastLayout(saved)
      ?.tabs.find((item) => item.id === 'home')
      ?.pages.flatMap((item) => item.cards)
      .find((item) => item.entity === 'vacuum.scooter');

  await page.locator('.segment', { hasText: 'Buttons' }).click();
  await expect.poll(() => vacuum()?.controls).toBe(true);
  await expect(card.locator('.fc-controls span')).toHaveCount(4);

  const before = saved.length;

  await page.locator('.segment', { hasText: 'Routines' }).click();
  await expect.poll(() => saved.length).toBe(before + 1);
  expect(vacuum()?.controls).toBeUndefined();
});

test('adds a server card for a system the tab lacks, and picks another system', async ({
  page,
  openFixture,
}) => {
  const saved: unknown[] = [];
  const grid = await openScreens(page, openFixture, saved, [1290, 700]);

  await page.getByRole('row', { name: /^Server/ }).click();
  await expect(grid.getByRole('button', { name: /^GLaDOS/ })).toBeVisible();

  const systems = () =>
    lastLayout(saved)
      ?.tabs.find((item) => item.id === 'home')
      ?.pages.flatMap((item) => item.cards)
      .flatMap((item) => (item.kind === 'server' ? [item.system] : []));

  await expect.poll(systems).toEqual(['glados']);
  await expect(grid.locator('.fc-meter')).toHaveCount(3);
  await page
    .locator('.se-picked')
    .getByRole('button', { name: /GLaDOS/ })
    .click();
  await page.getByRole('option', { name: 'atlas' }).click();
  await expect.poll(systems).toEqual(['atlas']);
  await expect(grid.getByRole('button', { name: /^atlas/ })).toBeVisible();
});

// Turns on Center the cards for the picked tab, and waits for it to save.
const centerHome = async (page: Page, saved: unknown[]) => {
  await page.locator('.se-check', { hasText: 'Center the cards' }).click();
  await expect(page.getByRole('checkbox', { name: 'Center the cards' })).toBeChecked();
  await expect
    .poll(() => lastLayout(saved)?.tabs.find((item) => item.id === 'home')?.center)
    .toBe(true);
};

test("centers a tab's cards in the preview, and drags still land on their cells", async ({
  page,
  openFixture,
}) => {
  const saved: unknown[] = [];
  const grid = await openScreens(page, openFixture, saved, [1290, 700]);
  const thermostat = grid.getByRole('button', { name: /^Thermostat/ });
  const left = async (locator: typeof grid) => (await locator.boundingBox())?.x ?? 0;
  const top = async (locator: typeof grid) => (await locator.boundingBox())?.y ?? 0;
  const area = await grid.boundingBox();
  const cell = { width: (area?.width ?? 0) / 16, height: (area?.height ?? 0) / 10 };
  const [x, y] = [await left(thermostat), await top(thermostat)];

  // Home's cards span every column and rows 1 to 7 of 1 to 9: they move down a row.
  await centerHome(page, saved);
  await expect.poll(() => top(thermostat)).toBeCloseTo(y + cell.height, 0);
  expect(await left(thermostat)).toBeCloseTo(x, 0);

  // The strip's thumbnail draws Home centered too: the thermostat a row lower, from 20% down.
  const thumb = tab(page, 'Home').locator('.sb-box:not(.sb-header)').first();

  expect(await thumb.evaluate((element) => (element as HTMLElement).style.top)).toBe('20%');

  // The lights a column left leave one free: the block moves half a column right.
  await grid.getByRole('button', { name: /^Office lights/ }).focus();
  await page.keyboard.press('ArrowLeft');
  await expect(
    grid.getByRole('button', { name: /^Office lights, 4 by 3 cells at column 12, row 2/ }),
  ).toBeVisible();
  await expect.poll(() => left(thermostat)).toBeCloseTo(x + cell.width / 2, 0);

  // A drag a cell right moves Study desk a saved cell right, and the block stays put.
  const desk = grid.getByRole('button', { name: /^Study desk, 4 by 2 cells at column 7, row 6/ });
  const start = { x: (await left(desk)) + 20, y: (await top(desk)) + 20 };

  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  await page.mouse.move(start.x + cell.width / 2, start.y, { steps: 2 });
  await page.mouse.move(start.x + cell.width, start.y, { steps: 2 });
  await page.mouse.up();

  const moved = grid.getByRole('button', { name: /^Study desk, 4 by 2 cells at column 8, row 6/ });

  await expect(moved).toBeVisible();
  expect(await left(moved)).toBeCloseTo(start.x - 20 + cell.width, 0);
  expect(await left(thermostat)).toBeCloseTo(x + cell.width / 2, 0);

  // Saved where it was dragged to, in its stored cells; centering is only how it's drawn.
  await expect
    .poll(() => {
      const card = savedCard(saved, 'desk');

      return {
        center: lastLayout(saved)?.tabs.find((item) => item.id === 'home')?.center,
        x: card?.x,
        y: card?.y,
      };
    })
    .toEqual({ center: true, x: 7, y: 5 });
});

test('on a centered tab, a drag or a drop lands where it was let go', async ({
  page,
  openFixture,
}) => {
  const saved: unknown[] = [];
  const grid = await openScreens(page, openFixture, saved, [1290, 700]);
  const area = (await grid.boundingBox()) ?? { x: 0, y: 0, width: 0, height: 0 };
  const cell = { width: area.width / 16, height: area.height / 10 };

  await centerHome(page, saved);

  // Study desk three rows down, past the stage: the block moves up to fill the grid as it goes,
  // and the desk stays where it showed when let go, on the bottom rows.
  const desk = grid.getByRole('button', { name: /^Study desk/ });
  const from = (await desk.boundingBox()) ?? area;
  const start = { x: from.x + 20, y: from.y + 20 };

  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  await page.mouse.move(start.x, start.y + cell.height * 1.5, { steps: 2 });
  await page.mouse.move(start.x, start.y + cell.height * 3, { steps: 2 });

  const dropped = (await desk.boundingBox()) ?? area;

  await page.mouse.up();
  await expect.poll(() => savedCard(saved, 'desk')).toMatchObject({ x: 6, y: 8 });
  expect((await desk.boundingBox())?.y).toBeCloseTo(dropped.y, 0);
  expect(dropped.y + dropped.height).toBeLessThanOrEqual(area.y + area.height + 1);

  // A clock from the library dropped on the empty cell drawn at column 7, row 5 shows there once
  // the block centers around it, within the half cell centering can move it.
  await page.getByRole('row', { name: /^Clock/ }).dragTo(grid, {
    targetPosition: { x: cell.width * 6.5, y: cell.height * 4.5 },
  });

  const clock = grid.getByRole('button', { name: /^Clock/ });

  await expect(clock).toBeVisible();
  await expect.poll(() => savedCard(saved, 'clock')).toBeDefined();

  const drawn = (await clock.boundingBox()) ?? area;

  expect(Math.abs((drawn.x - area.x) / cell.width - 6)).toBeLessThanOrEqual(0.5);
  expect(Math.abs((drawn.y - area.y) / cell.height - 4)).toBeLessThanOrEqual(0.5);
});

test('Vim moves between cards, and between the editor panes', async ({ page, openFixture }) => {
  const grid = await openScreens(page, openFixture, [], [1290, 700]);

  await page.evaluate('setVimMode(true)');
  await grid.getByRole('button', { name: /^Thermostat/ }).focus();
  await page.keyboard.press('j');
  await expect(grid.getByRole('button', { name: /^Office lights/ })).toBeFocused();
  await page.keyboard.press('Control+l');
  await expect(page.locator('.se-picked :focus')).toHaveCount(1);
  await page.keyboard.press('Control+h');
  await expect(grid.locator(':focus')).toHaveCount(1);
});

test("a tab's icon is found by any part of its name, and removed again", async ({
  page,
  openFixture,
}) => {
  const saved: unknown[] = [];

  await openScreens(page, openFixture, saved, [1290, 700]);

  const panel = page.locator('.se-picked');
  const search = panel.getByRole('combobox', { name: 'Icon' });

  // The tab's name and the icon search are one height, the app's field height.
  const [name, icon] = await Promise.all([
    panel.getByRole('textbox', { name: 'Name' }).boundingBox(),
    panel.locator('.se-icon-picker .combo-group').boundingBox(),
  ]);

  expect(name?.height).toBeGreaterThanOrEqual(40);
  expect(Math.abs((name?.height ?? 0) - (icon?.height ?? 0))).toBeLessThan(1);

  // "comp" finds the computer, drawn beside its name, and picking it saves.
  await search.fill('comp');
  await expect(page.getByRole('option')).toHaveText(['Computer, monitor']);
  await expect(page.getByRole('option', { name: 'Computer, monitor' }).locator('svg')).toHaveCount(
    1,
  );
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  await expect
    .poll(() => lastLayout(saved)?.tabs.find((item) => item.id === 'home')?.icon)
    .toBe('monitor');
  await expect(search).toHaveValue('Computer, monitor');

  // Those starting with the words come first; nonsense finds none.
  await search.fill('lamp');
  await expect(page.getByRole('option')).toHaveText(['Lamp', 'Desk lamp, office']);
  await search.fill('zzz');
  await expect(page.getByText('No icon matches that.')).toBeVisible();
  await page.keyboard.press('Escape');

  // Remove icon puts the tab back to none.
  await panel.getByRole('button', { name: 'Remove icon' }).click();
  await expect
    .poll(() => lastLayout(saved)?.tabs.find((item) => item.id === 'home'))
    .not.toHaveProperty('icon');
});

test('room chips are offered only on a tab with devices or cameras, or chips on', async ({
  page,
  openFixture,
}) => {
  const saved: unknown[] = [];

  await openScreens(page, openFixture, saved, [1290, 700]);

  const chips = page.getByRole('checkbox', { name: 'Show rooms as chips above the cards' });

  await expect(chips).toBeChecked();
  await tab(page, 'Today').click();
  await expect(page.getByRole('heading', { name: 'Today' })).toBeVisible();
  await expect(chips).toHaveCount(0);

  // Home's devices give them a use, so turning them off there leaves the choice to turn back on.
  await tab(page, 'Home').click();
  await page.locator('.se-check', { hasText: 'Show rooms as chips' }).click();
  await expect(chips).not.toBeChecked();
  await expect
    .poll(() => lastLayout(saved)?.tabs.find((item) => item.id === 'home')?.areaChips)
    .toBe(false);
});

test('the screen, page and picked card are in the address, so going back keeps the place', async ({
  page,
  openFixture,
}) => {
  const grid = await openScreens(page, openFixture, [], [1290, 700]);
  const search = () => page.evaluate('router.state.location.search');

  await grid.getByRole('button', { name: /^Office lights/ }).click();
  await expect(page.getByRole('heading', { name: 'Office lights' })).toBeVisible();
  await expect.poll(search).toEqual({ screen: 'home', card: 'lights' });

  await page.evaluate(`router.navigate({ to: '/settings/frame' })`);
  await expect(page.getByRole('heading', { name: 'Where it shows' })).toBeVisible();
  await page.evaluate(
    `router.navigate({ to: '/settings/frame/screens', search: { screen: 'home', card: 'lights' } })`,
  );
  await expect(page.getByRole('heading', { name: 'Office lights' })).toBeVisible();
  await expect(grid.getByRole('button', { name: /^Office lights/ })).toHaveAttribute(
    'aria-pressed',
    'true',
  );

  // Another screen starts with nothing picked.
  await tab(page, 'Weather').click();
  await expect.poll(search).toEqual({ screen: 'weather' });

  // An address it can't read opens the editor at its first tab and page rather than an error.
  await page.evaluate(
    `router.navigate({ to: '/settings/frame/screens', search: { screen: '${'x'.repeat(41)}', page: -1 } })`,
  );
  await expect(page.getByText(/^Tab 1 of 3, with \d+ cards?\./)).toBeVisible();
});

// Everything a finger or a screen reader reaches, outside the rows that scroll sideways on purpose.
// React Aria's visually hidden inputs, like a slider's, draw nothing wherever their box falls.
const outside = (page: Page) =>
  page.evaluate(() => {
    const width = window.innerWidth;
    const skipped = '.se-strip, .sp-strip, .frame-stage, [style*="clip-path: inset(50%)"]';

    return [...document.querySelectorAll('input, button, [role="button"], .sp-field, .se-field')]
      .filter((element) => !element.closest(skipped))
      .map((element) => ({ element, box: element.getBoundingClientRect() }))
      .filter(({ box }) => box.width > 0 && (box.left < -1 || box.right > width + 1))
      .map(
        ({ element, box }) =>
          `${element.textContent?.trim().slice(0, 30) ?? ''} ${box.left}-${box.right}`,
      );
  });

// A finger pressing on `from`, moving by `dx` and letting go, as Chromium sends real touches.
const touchDrag = async (page: Page, from: { x: number; y: number }, dx: number) => {
  const cdp = await page.context().newCDPSession(page);
  const point = (x: number) => [{ x, y: from.y }];

  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: point(from.x) });

  for (const step of [0.25, 0.5, 0.75, 1])
    await cdp.send('Input.dispatchTouchEvent', {
      type: 'touchMove',
      touchPoints: point(from.x + dx * step),
    });

  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
};

test.describe('on a phone', () => {
  test.use({ isMobile: true, hasTouch: true });

  for (const size of [
    [390, 844],
    [360, 780],
  ] as const)
    test(`Settings, Frame and Edit screens fit a ${size.join(' by ')} phone`, async ({
      page,
      openFixture,
    }) => {
      await fakeBackend(page, frameBackend([], fullHomeView));
      await openSettingsLayout(page, openFixture, 'frame', ...size);
      await expect(page.getByRole('heading', { name: 'Where it shows' })).toBeVisible();
      expect(await noSidewaysScroll(page)).toBe(true);
      expect(await outside(page)).toEqual([]);
      await page.locator('.sp-night').scrollIntoViewIfNeeded();
      expect(await outside(page)).toEqual([]);

      // Night's two times sit side by side under its title.
      const times = page.locator('.sp-time');

      const [start, end] = await Promise.all([
        times.nth(0).boundingBox(),
        times.nth(1).boundingBox(),
      ]);

      expect(Math.abs((start?.y ?? 0) - (end?.y ?? 1))).toBeLessThan(2);

      await page.getByRole('link', { name: 'Edit screens' }).click();
      await tab(page, 'Home').click();

      const grid = page.getByRole('group', { name: 'Cards on the screen' });

      await expect(grid.getByRole('button')).toHaveCount(6);
      expect(await noSidewaysScroll(page)).toBe(true);
      expect(await outside(page)).toEqual([]);

      const stage = await page.locator('.se-center .frame-stage').boundingBox();

      expect(stage?.width ?? 0).toBeGreaterThanOrEqual(300);

      await expect(page.locator('.se-center .se-hint-touch')).toBeVisible();
      await expect(page.locator('.se-center .se-hint-keys')).toBeHidden();

      // A finger drags Study desk one cell to the right.
      const desk = grid.getByRole('button', {
        name: /^Study desk, 5 by 2 cells at column 7, row 4/,
      });

      const box = await desk.boundingBox();

      if (!box) throw new Error('Study desk has no box.');

      await touchDrag(
        page,
        { x: box.x + box.width / 2, y: box.y + box.height / 2 },
        (stage?.width ?? 0) / 16,
      );
      await expect(
        grid.getByRole('button', { name: /^Study desk, 5 by 2 cells at column 8, row 4/ }),
      ).toBeVisible();
    });
});

test('adds a page to a full Home, moves a card to it, and saves', async ({ page, openFixture }) => {
  const saved: unknown[] = [];

  await fakeBackend(page, frameBackend(saved, fullHomeView));
  await openSettingsLayout(page, openFixture, 'frame', 1290, 700);
  await page.getByRole('link', { name: 'Edit screens' }).click();
  await tab(page, 'Home').click();

  const grid = page.getByRole('group', { name: 'Cards on the screen' });

  // A clock on Home, which has no room.
  await page.getByRole('row', { name: /^Clock/ }).click();
  await expect(grid.getByRole('button', { name: /^Clock/ })).toBeVisible();

  // Picking Office shows only its devices and cameras, packed as the frame does: from the top
  // left, with no gaps. The clock, the thermostat and the camera hide.
  await page.locator('.se-center').getByRole('button', { name: 'Office', exact: true }).click();
  await expect(grid.getByRole('button')).toHaveCount(4);
  await expect(grid.getByRole('button', { name: /^Clock/ })).toHaveCount(0);
  await expect(
    grid.getByRole('button', { name: /^Office lights, 5 by 2 cells at column 1, row 2/ }),
  ).toBeVisible();
  await expect(
    grid.getByRole('button', { name: /^Study desk, 5 by 2 cells at column 6, row 2/ }),
  ).toBeVisible();
  await expect(
    grid.getByRole('button', { name: /^Temperature, 5 by 2 cells at column 11, row 2/ }),
  ).toBeVisible();
  await expect(
    grid.getByRole('button', { name: /^Humidity, 5 by 2 cells at column 1, row 4/ }),
  ).toBeVisible();
  await page.locator('.se-center').getByRole('button', { name: 'All', exact: true }).click();
  await expect(grid.getByRole('button', { name: /^Clock/ })).toBeVisible();

  // Add a page: it shows, empty, and the strip numbers both pages.
  await page.getByRole('button', { name: 'Add a page to Home' }).click();
  await expect(grid.getByRole('button')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Home, page 2' })).toBeVisible();

  // Back on page 1, Study desk moves to page 2.
  await page.getByRole('button', { name: 'Home, page 1' }).click();
  await grid.getByRole('button', { name: /^Study desk/ }).click();
  await page.getByRole('button', { name: /Move to page/ }).click();
  await page.getByRole('option', { name: 'Page 2' }).click();
  await expect(grid.getByRole('button')).toHaveCount(1);
  await expect(
    grid.getByRole('button', { name: /^Study desk, 5 by 2 cells at column 1, row 2/ }),
  ).toBeVisible();

  await expect
    .poll(() =>
      lastLayout(saved)
        ?.tabs.find((item) => item.id === 'home')
        ?.pages.map((item) => item.cards.map((card) => card.id)),
    )
    .toEqual([['thermostat', 'lights', 'temperature', 'humidity', 'door', 'clock'], ['desk']]);
});

// A frame with nothing paired yet and Immich not connected, the way a first look at it is.
const unpaired: typeof frameView = {
  ...frameView,
  devices: [],
  voice: [],
  immich: { configured: false, searchRefused: false, facesRefused: false },
};

// On a phone the cards' sentences wrap by the fixture's own words, so only the bench, on the demo's
// usual frame, checks that width.
for (const [width, height] of [[1440, 900]] as const)
  test(`Settings, Frame keeps the wall, where it shows and each card in place while it loads, at ${width}px`, async ({
    page,
    openFixture,
  }) => {
    await rememberCounts(page, {
      'frame:devices': 0,
      'frame:tabs': unpaired.layout.tabs.length,
    });

    const release = await openHeldSection(page, openFixture, 'frame', frameBackend([], unpaired), {
      width,
      height,
    });

    await expect(page.locator('.sp-card')).toHaveCount(4);
    await expectSectionStill(page, release, [
      '.sp-now-row',
      '.sp-wall-stage',
      '.sp-where-list',
      '.sp-bright',
      '.sp-card',
    ]);
  });

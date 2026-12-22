/** @vitest-environment happy-dom */
import { expect, it } from 'bun:test';

import { act, screen, waitFor, within } from '@testing-library/react';
import { FrameSettingsUpdateSchema } from '@visor/frame-shared/wire/frame';
import * as z from 'zod/mini';

import { renderSettings } from '../settings-page.fixture';
import { fakeSettings } from '../settings-server.fixture';
import {
  frameBackend,
  frameSetup,
  frameUpdatable,
  frameView,
} from './frame-settings-backend.fixture';
import type { FrameRefusals } from './frame-settings-backend.fixture';

const openFrameSettings = async (
  saved: unknown[] = [],
  refusals: FrameRefusals = {},
  start = frameView,
) => {
  const frame = frameBackend(saved, start, refusals);

  const settings = fakeSettings();

  const view = await renderSettings(
    '/settings/frame',
    async (request) => (await frame(request)) ?? settings.handleRequest(request),
  );

  await screen.findByRole('heading', { name: 'Where it shows' });

  return view;
};

type Opened = Awaited<ReturnType<typeof openFrameSettings>>;

const section = (id: string) =>
  within(document.querySelector<HTMLElement>(`[data-setting-id="${id}"]`)!);

const segment = (text: string) =>
  [...document.querySelectorAll<HTMLElement>('.segment')].find((each) =>
    each.textContent?.includes(text),
  )!;

const lastLayout = (saved: unknown[]) => z.parse(FrameSettingsUpdateSchema, saved.at(-1)).layout;

const homeCards = (saved: unknown[]) =>
  lastLayout(saved)
    ?.tabs.find((item) => item.id === 'home')
    ?.pages.flatMap((item) => item.cards);

const openScreens = async (saved: unknown[]) => {
  const view = await openFrameSettings(saved);

  await view.user.click(screen.getByRole('link', { name: 'Edit screens' }));
  await waitFor(() => view.element('.se-page'));
  await view.user.click(
    within(screen.getByRole('grid', { name: 'Tabs, left to right' })).getByRole('row', {
      name: /^Home/,
    }),
  );

  const grid = within(screen.getByRole('group', { name: 'Cards on the screen' }));

  await waitFor(() => expect(grid.getAllByRole('button')).toHaveLength(3));

  return { ...view, grid };
};

const press = async ({ user }: Opened, slider: HTMLElement, key: string) => {
  act(() => slider.focus());
  await user.keyboard(key);
};

it('shows the wall, where it shows, and saves each choice with Undo', async () => {
  const saved: unknown[] = [];
  const view = await openFrameSettings(saved);
  const where = section('frame.devices');

  await waitFor(() =>
    expect(view.element('.sp-wall .frame-stage').getAttribute('style')).toMatch(/photos\/photo-1/),
  );
  expect(screen.getByText('On the wall now: photos. A tap shows Today.')).toBeTruthy();
  expect(where.getByText('Online, showing photos')).toBeTruthy();
  expect(view.element('[data-setting-id="frame.devices"]').textContent).toContain(
    'YHK AEEZO · app 2.0.2 · paired Nov 11',
  );
  expect(where.getByText('Office Voice PE')).toBeTruthy();
  expect(screen.getByText("To crop around faces, give Visor's Immich key face.read.")).toBeTruthy();

  await view.user.click(segment('Shuffled'));
  await waitFor(() => expect(saved).toEqual([{ photoOrder: 'shuffle' }]));
  await screen.findByText('Photos show shuffled.');
  await view.user.click(screen.getByRole('button', { name: 'Undo' }));
  await waitFor(() => expect(saved).toEqual([{ photoOrder: 'shuffle' }, { photoOrder: 'album' }]));

  await view.user.click(screen.getByRole('button', { name: /Back to photos after/ }));
  await view.user.click(await screen.findByRole('option', { name: '2 min' }));
  await waitFor(() => expect(lastLayout(saved)?.idleAfter).toBe(120));
  await waitFor(() =>
    expect(document.body.textContent).toContain(
      'After 2 min without a touch, the frame goes back to photos.',
    ),
  );

  await press(view, screen.getByRole('slider', { name: 'Night ends' }), '{ArrowRight}');
  await waitFor(() => expect(saved.at(-1)).toEqual({ night: { start: '22:00', end: '07:15' } }));
});

it('says a frame that runs an older app trusts only its pinned certificate', async () => {
  const { element } = await openFrameSettings([], {}, frameUpdatable);

  await waitFor(() =>
    expect(element('[data-setting-id="frame.devices"]').textContent).toContain(
      ' · trusts one certificate · ',
    ),
  );
});

it('renames a frame in place and keeps Revoke in its menu', async () => {
  const saved: unknown[] = [];
  const { user } = await openFrameSettings(saved);
  const where = section('frame.devices');

  await user.click(where.getByRole('button', { name: 'Rename Wall frame' }));

  const rename = await screen.findByRole('textbox', { name: 'Frame name' });

  await user.clear(rename);
  await user.type(rename, 'Hall{Enter}');
  await waitFor(() => expect(saved).toEqual([{ name: 'Hall' }]));

  await user.click(where.getByRole('button', { name: 'More for Wall frame' }));
  await user.click(await screen.findByRole('menuitem', { name: 'Revoke…' }));

  const confirm = await screen.findByRole('alertdialog', { name: 'Revoke Wall frame?' });

  await user.click(within(confirm).getByRole('button', { name: 'Revoke' }));
  await waitFor(() => expect(saved.at(-1)).toEqual({ revoked: frameView.devices[0]?.id }));
  await waitFor(() => expect(where.queryByText('YHK AEEZO', { exact: false })).toBeNull());
});

it('a refused change goes back and says why, and offers no Undo', async () => {
  const saved: unknown[] = [];
  const refusals: FrameRefusals = {};
  const { user } = await openFrameSettings(saved, refusals);

  refusals.saves = 'The frame settings are read-only right now.';
  await user.click(segment('Shuffled'));
  await screen.findByText("Couldn't save that change to the frame");
  expect(screen.getAllByText('The frame settings are read-only right now.').length).toBeGreaterThan(
    0,
  );
  await waitFor(() =>
    expect(screen.getByRole<HTMLInputElement>('radio', { name: 'In order' }).checked).toBe(true),
  );
  expect(screen.queryByRole('button', { name: 'Undo' })).toBeNull();
  expect(saved).toEqual([]);

  const where = section('frame.devices');

  await user.click(where.getByRole('button', { name: 'More for Wall frame' }));
  await user.click(await screen.findByRole('menuitem', { name: 'Revoke…' }));

  const confirm = await screen.findByRole('alertdialog', { name: 'Revoke Wall frame?' });

  await user.click(within(confirm).getByRole('button', { name: 'Revoke' }));
  await within(confirm).findByText('The frame settings are read-only right now.');
  expect(where.getByText('Online, showing photos')).toBeTruthy();
});

it("the Brightness card sets the frame's levels, with Undo", async () => {
  const saved: unknown[] = [];
  const view = await openFrameSettings(saved);
  const card = section('frame.brightness');
  const own = card.getByRole<HTMLInputElement>('switch', { name: "The frame's own by day" });
  const day = () => card.getByRole('slider', { name: 'By day' });

  expect(own.checked).toBe(true);
  expect(day().hasAttribute('disabled')).toBe(true);
  expect(card.getByText('Auto')).toBeTruthy();
  expect(card.getByText('5%')).toBeTruthy();

  await view.user.click(card.getByText("The frame's own by day"));
  await waitFor(() => expect(saved).toEqual([{ brightness: { day: 100, night: 5 } }]));
  await waitFor(() => expect(day().hasAttribute('disabled')).toBe(false));

  await press(view, day(), '{ArrowLeft}');
  await waitFor(() => expect(saved.at(-1)).toEqual({ brightness: { day: 99, night: 5 } }));
  await card.findByText('99%');

  await press(view, card.getByRole('slider', { name: 'At night' }), '{ArrowLeft}');
  await waitFor(() => expect(saved.at(-1)).toEqual({ brightness: { day: 99, night: 4 } }));
  await screen.findByText('At night the frame is at 4%.');

  await view.user.click(screen.getByRole('button', { name: 'Undo' }));
  await waitFor(() => expect(saved.at(-1)).toEqual({ brightness: { day: 99, night: 5 } }));

  await view.user.click(card.getByText("The frame's own by day"));
  await waitFor(() => expect(saved.at(-1)).toEqual({ brightness: { night: 5 } }));
  await waitFor(() => expect(day().hasAttribute('disabled')).toBe(true));
});

it('the Photos card offers Recent photos first, then the albums, and saves the source', async () => {
  const saved: unknown[] = [];
  const { user } = await openFrameSettings(saved);
  const card = section('frame.photos');
  const menu = card.getByRole('button', { name: /Show photos from/ });

  await waitFor(() => expect(menu.textContent).toContain('Family'));
  await card.findByText('214 photos');

  await user.click(menu);
  await waitFor(() =>
    expect(screen.getAllByRole('option').map((option) => option.textContent)).toEqual([
      'Recent photos',
      'Family',
      'No photos',
    ]),
  );
  await user.click(screen.getByRole('option', { name: 'Recent photos' }));
  await waitFor(() => expect(saved).toEqual([{ source: { kind: 'recent' } }]));
  await waitFor(() => expect(menu.textContent).toContain('Recent photos'));
  await card.findByText('Your last 120');
  await screen.findByText('The frame shows Recent photos.');

  await user.click(screen.getByRole('button', { name: 'Undo' }));
  await waitFor(() => expect(saved.at(-1)).toEqual({ source: { kind: 'album', id: 'album-1' } }));
  await waitFor(() => expect(menu.textContent).toContain('Family'));

  await user.click(menu);
  await user.click(await screen.findByRole('option', { name: 'No photos' }));
  await waitFor(() => expect(saved.at(-1)).toEqual({ source: null }));
});

it('Pair a frame shows a setup code and its command, or why it has none', async () => {
  const refusals: FrameRefusals = {};
  const { user } = await openFrameSettings([], refusals);

  await user.click(screen.getByRole('button', { name: 'Pair a frame' }));

  const dialog = within(await screen.findByRole('dialog', { name: 'Pair a frame' }));

  await waitFor(() =>
    expect(dialog.getByRole<HTMLInputElement>('textbox', { name: 'Setup command' }).value).toBe(
      frameSetup.command,
    ),
  );
  expect(dialog.getByRole<HTMLInputElement>('textbox', { name: 'Setup code' }).value).toBe(
    frameSetup.setup,
  );
  expect(
    dialog.getByText(/The frame trusts Visor's certificate authority 9A5083F2…59FB/),
  ).toBeTruthy();
  await user.click(dialog.getByRole('button', { name: 'Done' }));
  await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Pair a frame' })).toBeNull());

  refusals.saves = 'Turn on Share on this network first.';
  await user.click(screen.getByRole('button', { name: 'Pair a frame' }));

  const refused = within(await screen.findByRole('dialog', { name: 'Pair a frame' }));

  await refused.findByText('Turn on Share on this network first.');
  expect(refused.queryByRole('textbox', { name: 'Setup command' })).toBeNull();
});

it("a vacuum's card shows its routines, or its buttons when picked", async () => {
  const saved: unknown[] = [];
  const { grid, user, element } = await openScreens(saved);

  await user.click(segment('Devices'));
  await user.click(await screen.findByRole('option', { name: /^Scooter/ }));

  const card = await waitFor(() => element('.fc-tile[data-domain="vacuum"]'));
  const vacuum = () => homeCards(saved)?.find((item) => item.entity === 'vacuum.scooter');

  expect(
    [...card.querySelectorAll('.fc-routines .fc-action')].map((each) => each.textContent),
  ).toEqual(['After Lunch', 'Feeding Area']);

  await user.click(segment('Buttons'));
  await waitFor(() => expect(vacuum()?.controls).toBe(true));
  await waitFor(() =>
    expect(
      element('.fc-tile[data-domain="vacuum"]').querySelectorAll('.fc-controls span'),
    ).toHaveLength(4),
  );

  const before = saved.length;

  await user.click(segment('Routines'));
  await waitFor(() => expect(saved).toHaveLength(before + 1));
  expect(vacuum()?.controls).toBeUndefined();
  expect(grid.getAllByRole('button')).toHaveLength(4);
});

it('adds a server card for a system the tab lacks, and picks another system', async () => {
  const saved: unknown[] = [];
  const { grid, user, element } = await openScreens(saved);

  const systems = () =>
    homeCards(saved)?.flatMap((item) => (item.kind === 'server' ? [item.system] : []));

  await user.click(screen.getByRole('row', { name: /^Server/ }));
  await grid.findByRole('button', { name: /^GLaDOS/ });
  await waitFor(() => expect(systems()).toEqual(['glados']));
  await user.click(within(element('.se-picked')).getByRole('button', { name: /GLaDOS/ }));
  await user.click(await screen.findByRole('option', { name: 'atlas' }));
  await waitFor(() => expect(systems()).toEqual(['atlas']));
  await grid.findByRole('button', { name: /^atlas/ });
});

it('room chips are offered only on a tab with devices or cameras, or chips on', async () => {
  const saved: unknown[] = [];
  const { user } = await openScreens(saved);
  const tabs = within(screen.getByRole('grid', { name: 'Tabs, left to right' }));

  const chips = () =>
    screen.queryByRole<HTMLInputElement>('checkbox', {
      name: 'Show rooms as chips above the cards',
    });

  expect(chips()?.checked).toBe(true);
  await user.click(tabs.getByRole('row', { name: /^Today/ }));
  await screen.findByRole('heading', { name: 'Today' });
  expect(chips()).toBeNull();

  await user.click(tabs.getByRole('row', { name: /^Home/ }));
  await user.click(await screen.findByText('Show rooms as chips above the cards'));
  await waitFor(() => expect(chips()?.checked).toBe(false));
  await waitFor(() =>
    expect(lastLayout(saved)?.tabs.find((item) => item.id === 'home')?.areaChips).toBe(false),
  );
});

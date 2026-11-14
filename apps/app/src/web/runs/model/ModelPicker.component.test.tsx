/** @jest-environment happy-dom */
import { afterEach, beforeEach, expect, it } from 'bun:test';

import { act, screen, waitFor, within } from '@testing-library/react';
import { renderComponent } from '@visor/testing/render.fixture';

import { PreferencesProvider } from '@/web/preferences/PreferencesProvider';

import { ModelPickerFixture } from './ModelPicker.fixture';

// The desktop popover's filters, catalogs and thinking menu. How the picker lays out at each width,
// its phone sheets and virtual scrolling stay in ModelPicker.browser.ts, and so does choosing a
// row: React Aria finds a focused row by a selector happy-dom can't parse for keys with quotes.

const SIZES = ['clientWidth', 'clientHeight'] as const;
const sizes = SIZES.map((name) => Object.getOwnPropertyDescriptor(HTMLElement.prototype, name));

// happy-dom lays nothing out, so the virtualized list would show no rows. Every element gets room
// for all of them, as a tall window would.
beforeEach(() => {
  Object.defineProperties(HTMLElement.prototype, {
    clientWidth: { configurable: true, get: () => 600 },
    clientHeight: { configurable: true, get: () => 20_000 },
  });
});

afterEach(() => {
  SIZES.forEach((name, index) => {
    const original = sizes[index];

    if (original) Object.defineProperty(HTMLElement.prototype, name, original);
    else Reflect.deleteProperty(HTMLElement.prototype, name);
  });
});

const openFixture = () => {
  const view = renderComponent(<ModelPickerFixture />, { wrapper: PreferencesProvider });
  const grid = () => screen.queryByRole('grid');
  const count = () => document.querySelector('.model-catalog-details [role="status"]')?.textContent;
  const expectCount = (text: string) => waitFor(() => expect(count()).toStartWith(text));

  const open = async () => {
    act(() => screen.getByRole('button', { name: /^Model \(applies/ }).focus());
    await view.user.keyboard('{Enter}');
    await waitFor(() => expect(grid()).not.toBeNull());
  };

  const search = async (text: string) => {
    await view.user.click(screen.getByRole('searchbox', { name: 'Search models' }));
    await view.user.keyboard(text);
    await expectCount('1 of ');
  };

  const rows = () => [...document.querySelectorAll<HTMLElement>('.model-row')];
  const press = (name: string) => view.user.click(screen.getByRole('button', { name }));

  return { ...view, open, search, expectCount, rows, press };
};

it('names each model row by its name and the identity it shows', async () => {
  const f = openFixture();

  await f.open();
  expect(f.rows()).toHaveLength(180);

  for (const row of f.rows()) {
    const name = row.querySelector<HTMLElement>('.model-row-name');

    expect(row.getAttribute('aria-label')).toBe(name?.textContent ?? '');
    expect(
      row.querySelector('.model-row-id .sr-only')?.textContent?.startsWith(name?.title ?? '-'),
    ).toBe(true);
  }

  const favorites = screen.getByRole('button', { name: 'Favorites' });

  expect(favorites.textContent).toBe('');
});

it('narrows the models by favorites, provider and search together', async () => {
  const f = openFixture();
  const favorites = () => screen.getByRole('button', { name: 'Favorites' });
  const provider = (name: string) => f.user.click(screen.getByRole('radio', { name }));

  await f.open();
  await f.user.click(favorites());
  await f.expectCount('1 of 180');
  expect(favorites().getAttribute('aria-pressed')).toBe('true');
  expect(f.rows()[0]?.textContent).toContain('model-0');
  await provider('beta');
  await f.expectCount('0 of 180');
  expect(document.querySelector('.model-picker-empty')?.textContent).toBe(
    'No models match these filters.',
  );
  await f.user.click(favorites());
  await f.expectCount('15 of 180');
  await provider('provider-with-an-extraordinarily-long-name');
  await f.expectCount('15 of 180');
  await provider('All');
  await f.expectCount('180 of 180');
  await f.search('model-178');
  await provider('beta');
  await f.expectCount('0 of 180');
  await provider('All');
  await f.expectCount('1 of 180');
  await f.user.click(screen.getByRole('button', { name: 'Clear model search' }));
  await f.expectCount('180 of 180');
});

it('chooses a thinking level from its menu by keyboard, skipping one it lacks', async () => {
  const f = openFixture();
  const thinking = screen.getByRole('button', { name: 'Thinking (applies to next request)' });

  act(() => thinking.focus());
  expect(document.activeElement?.textContent).toBe('Custom level');
  await f.user.keyboard('{Enter}');

  const menu = await screen.findByRole('menu');
  const item = (key: string) => menu.querySelector<HTMLElement>(`[data-key="${key}"]`);

  expect(item('disabled')?.getAttribute('aria-disabled')).toBe('true');
  expect(item('high')?.textContent).toBe('HighThink before answering');
  act(() => item('off')?.focus());
  await f.user.keyboard('{ArrowDown}');
  await waitFor(() => expect(document.activeElement).toBe(item('high')));
  await f.user.keyboard('{Enter}');
  await waitFor(() => expect(screen.queryByRole('menu')).toBeNull());
  expect(document.querySelector('output[aria-label="Selected thinking"]')?.textContent).toBe(
    'high',
  );
  await waitFor(() => expect(document.activeElement).toBe(thinking));

  await f.user.keyboard('{Enter}');
  await waitFor(() =>
    expect(
      screen.getByRole('menu').querySelector('[data-key="high"]')?.getAttribute('aria-checked'),
    ).toBe('true'),
  );
  await f.user.keyboard('{Escape}');
  await waitFor(() => expect(screen.queryByRole('menu')).toBeNull());
  await waitFor(() => expect(document.activeElement).toBe(thinking));
});

it('tells same-named models apart in a small catalog and names its favorites', async () => {
  const f = openFixture();

  await f.press('Switch catalog');
  await f.open();
  await f.expectCount('5 of 5');
  expect(f.rows()).toHaveLength(5);

  const identifiers = [...document.querySelectorAll('.model-row-id > [aria-hidden]')];

  expect(identifiers).toHaveLength(2);
  expect(new Set(identifiers.map((identifier) => identifier.textContent)).size).toBe(2);

  const details = document.querySelector<HTMLDetailsElement>('.model-catalog-details');
  const summary = details?.querySelector('summary');

  if (!details || !summary) throw new Error('The catalog details are missing.');

  await f.user.click(summary);
  expect(details.open).toBe(true);
  expect(within(details).getByText('work favorites')).toBeTruthy();
});

it('identifies every model in a realistic catalog', async () => {
  const f = openFixture();

  await f.press('Realistic catalog');
  await f.open();
  await f.expectCount('10 of 10');
  expect(f.rows()).toHaveLength(10);
  expect(
    f.rows().every((row) => {
      const name = row.querySelector<HTMLElement>('.model-row-name');

      return Boolean(
        name?.title &&
        row.querySelector('.model-row-id .sr-only')?.textContent?.startsWith(name.title),
      );
    }),
  ).toBe(true);
});

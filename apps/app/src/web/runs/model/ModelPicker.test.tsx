/** @vitest-environment happy-dom */
import { afterEach, beforeEach, expect, it } from 'bun:test';

import { act, screen, waitFor, within } from '@testing-library/react';
import type { ModelOption } from '@visor/shared/models/model-options';
import { renderComponent } from '@visor/testing/render.fixture';
import type { ComponentProps } from 'react';
import { Dialog } from 'react-aria-components';

import { PreferencesProvider } from '~/web/preferences/PreferencesProvider';

import { ModelPicker } from './ModelPicker';
import { ModelPickerFixture } from './ModelPicker.fixture';
import { ModelPickerContent } from './ModelPickerContent';
import { PickerRouter } from './picker-router.fixture';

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
  const count = () => document.querySelector('.model-picker-count')?.textContent;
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

  const thinking = screen.getByRole('button', {
    name: 'Thinking (applies to next request): Custom level',
  });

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

it('tells same-named models apart in a small catalog and links to choosing them', async () => {
  const f = openFixture();

  await f.press('Switch catalog');
  await f.open();
  await f.expectCount('5 of 5');
  expect(f.rows()).toHaveLength(5);

  const identifiers = [...document.querySelectorAll('.model-row-id > [aria-hidden]')];

  expect(identifiers).toHaveLength(2);
  expect(new Set(identifiers.map((identifier) => identifier.textContent)).size).toBe(2);

  expect(screen.getByRole('link', { name: 'Choose models' }).getAttribute('href')).toBe(
    '/settings/models?setting=models.picker',
  );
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

const models: ModelOption[] = [
  {
    provider: 'z-provider',
    id: 'reasoning-v2',
    name: 'Reasoning',
    thinkingLevels: ['high'],
    contextWindow: 200_000,
  },
  {
    provider: 'a-provider',
    id: 'fast-v1',
    name: 'Fast',
    thinkingLevels: ['off'],
    contextWindow: 100_000,
  },
  {
    provider: 'a-provider',
    id: 'reasoning-v1',
    name: 'Reasoning',
    thinkingLevels: ['off', 'high'],
    contextWindow: 100_000,
  },
];

const [selected, fast, older] = models;

if (!selected || !fast || !older) throw new Error('Missing model fixture');

type ContentProps = ComponentProps<typeof ModelPickerContent>;

const renderContent = (props: Partial<ContentProps>) =>
  renderComponent(
    <PickerRouter>
      <Dialog>
        <ModelPickerContent
          alertIds={{ title: 'alert-title', reason: 'alert-reason' }}
          models={models}
          selected={selected}
          onSelect={() => {
            throw new Error('Rendering or searching must not select a model');
          }}
          onFavoriteChange={() => {
            throw new Error('Rendering must not change a favorite');
          }}
          {...props}
        />
      </Dialog>
    </PickerRouter>,
  );

const count = () => screen.getByRole('status').textContent;

it('uses a searchable dialog and grid rows with their own favorite toggle', () => {
  renderContent({ preferences: { favorites: ['z-provider/reasoning-v2'] } });

  expect(screen.getByRole('searchbox', { name: 'Search models' })).toBeTruthy();
  expect(count()).toContain('3 of 3 models');
  expect(screen.getByRole('link', { name: 'Choose models' }).getAttribute('href')).toBe(
    '/settings/models?setting=models.picker',
  );
  expect(
    screen
      .getByRole('button', { name: 'Remove Reasoning (z-provider) from favorites' })
      .getAttribute('aria-pressed'),
  ).toBe('true');
  expect(screen.getByRole('radiogroup', { name: 'Filter by provider' })).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Favorites' })).toBeTruthy();

  const rows = within(screen.getByRole('grid'))
    .getAllByRole('row')
    .filter((row) => row.getAttribute('aria-label'));

  expect(rows.map((row) => row.textContent?.includes('reasoning-v2'))).toEqual([
    true,
    false,
    false,
  ]);
  expect(rows[0]?.textContent).toContain('Current model');
});

it('shows an absent current model separately without synthesizing a selectable row', () => {
  renderContent({
    models: [],
    selected: { provider: 'custom', id: 'not-listed', name: 'Custom' },
    context: 'defaults',
    onClear: () => {},
  });

  expect(screen.getByText(/custom\/not-listed · Not listed/)).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Use default model' })).toBeTruthy();
  expect(
    within(screen.getByRole('grid', { name: 'Known models' })).queryByRole('row', {
      name: 'Custom',
    }),
  ).toBeNull();
});

it('turns the stars off without favorites to show', () => {
  const { unmount } = renderContent({});

  expect(
    screen
      .getAllByRole<HTMLButtonElement>('button', { name: /favorites$/ })
      .map((star) => star.disabled),
  ).toEqual([true, true, true]);
  unmount();
  renderContent({ models: [], preferences: { favorites: [] } });
  expect(screen.getByText(/No models are listed by the current Visor filter/)).toBeTruthy();
});

it('keeps the model in use in its list, tagged hidden, when the owner left it out', () => {
  renderContent({ models: [fast, older], hidden: [selected], preferences: { favorites: [] } });

  expect(count()).toContain('3 of 3 models');
  expect(screen.getByText(/Current model · Hidden from the picker/)).toBeTruthy();
  expect(screen.queryByText(/Not listed/)).toBeNull();
});

const trigger = (props: Partial<ComponentProps<typeof ModelPicker>>) =>
  renderComponent(
    <ModelPicker models={models} isDisabled={false} onChange={() => {}} {...props} />,
  );

it('reads as the default model with nothing selected, unless told what to ask for', () => {
  const { unmount } = trigger({});

  expect(screen.getByRole('button', { name: /^Model/ }).textContent).toBe('Use default model');
  unmount();
  trigger({ placeholder: 'Choose a model' });
  expect(screen.getByRole('button', { name: /^Model/ }).textContent).toBe('Choose a model');
});

it('marks a refused model, a favorite here, Unavailable in the list and on the trigger, with why', () => {
  const reason = 'z-provider refused it (subscription)';

  const { unmount } = renderContent({
    unavailable: { kind: 'refused', reason },
    marks: [
      {
        provider: 'z-provider',
        modelId: 'reasoning-v2',
        kind: 'refused',
        reason,
        since: '2026-11-09T08:00:00.000Z',
      },
    ],
    preferences: { favorites: ['z-provider/reasoning-v2'] },
    onSelect: () => {},
    onFavoriteChange: () => {},
  });

  expect(screen.getByText('Reasoning is unavailable')).toBeTruthy();
  expect(screen.getByText(`${reason}.`)).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Try it again' })).toBeTruthy();
  expect(screen.getAllByText('Unavailable')).toHaveLength(1);
  expect(
    screen.getByText(/Current model · Unavailable: z-provider refused it \(subscription\)$/),
  ).toBeTruthy();
  unmount();

  trigger({ selected, unavailable: { kind: 'refused', reason } });
  expect(
    screen.getByRole('button', {
      name: `Model (applies to next request): Reasoning, unavailable: ${reason}`,
    }),
  ).toBeTruthy();
});

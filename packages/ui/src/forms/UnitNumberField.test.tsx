/** @vitest-environment happy-dom */
import { expect, it } from 'bun:test';

import { screen, within } from '@testing-library/react';
import { renderComponent } from '@visor/testing/render.fixture';

import { UnitNumberFields } from './UnitNumberField.fixture';

const render = () => renderComponent(<UnitNumberFields />);

const saved = () => document.querySelector('#saved')?.textContent;

const field = (name: string) =>
  within(screen.getByRole('textbox', { name }).closest<HTMLElement>('.field')!);

it('types, steps and clamps to its range', async () => {
  const { user } = render();
  const limit = screen.getByRole<HTMLInputElement>('textbox', { name: 'Time limit' });

  const typeOver = async (text: string) => {
    await user.clear(limit);
    await user.type(limit, text);
    await user.tab();
  };

  await typeOver('12');
  expect(saved()).toBe('12');

  await user.click(field('Time limit').getByRole('button', { name: /^Increase/ }));
  expect(saved()).toBe('13');
  await user.click(field('Time limit').getByRole('button', { name: /^Decrease/ }));
  expect(saved()).toBe('12');

  await typeOver('90');
  expect(saved()).toBe('60');
  expect(limit.value).toBe('60');
  expect(
    field('Time limit')
      .getByRole('button', { name: /^Increase/ })
      .hasAttribute('disabled'),
  ).toBe(true);

  await typeOver('0');
  expect(saved()).toBe('1');
});

it('a disabled field takes no input and its steppers do nothing', () => {
  render();

  const retry = screen.getByRole<HTMLInputElement>('textbox', { name: 'Retry after' });

  expect(retry.disabled).toBe(true);
  expect(field('Retry after').getAllByRole('button')).toHaveLength(2);
  expect(
    field('Retry after')
      .getAllByRole('button')
      .every((button) => button.hasAttribute('disabled')),
  ).toBe(true);
  expect(retry.closest('.unit-number-group')?.hasAttribute('data-disabled')).toBe(true);
});

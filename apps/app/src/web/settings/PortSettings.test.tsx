/** @vitest-environment happy-dom */
import { expect, it } from 'bun:test';

import { fireEvent, screen } from '@testing-library/react';
import type { SettingsValues } from '@visor/shared/settings/settings';
import { renderComponent } from '@visor/testing/render.fixture';
import { useState } from 'react';
import type { FC } from 'react';

import { settingsFixture } from './fixtures.test-utils';
import { PortSettings } from './PortSettings';

const Ports: FC<{ range: SettingsValues['managedPortRange'] }> = ({ range }) => {
  const [value, setValue] = useState({ ...settingsFixture.settings, managedPortRange: range });

  return (
    <PortSettings
      value={value}
      onChange={(patch) => setValue((current) => ({ ...current, ...patch }))}
      disabled={false}
    />
  );
};

const open = (range: SettingsValues['managedPortRange'] = { min: 3000, max: 3999 }) => {
  renderComponent(<Ports range={range} />);

  const group = screen.getByRole('group', { name: 'Port range' });

  return {
    group,
    first: screen.getByRole('textbox', { name: 'First port' }),
    last: screen.getByRole('textbox', { name: 'Last port' }),
  };
};

it('puts both ports in one group, each named for search and screen readers, with the count', () => {
  const { group, first, last } = open();

  expect(group.contains(first) && group.contains(last)).toBe(true);
  expect(first).toHaveProperty('value', '3000');
  expect(last).toHaveProperty('value', '3999');
  expect(group.querySelector('[data-setting-id="managedPortRange.min"]')?.contains(first)).toBe(
    true,
  );
  expect(group.querySelector('[data-setting-id="managedPortRange.max"]')?.contains(last)).toBe(
    true,
  );
  expect(group.querySelector('.range-field-to')?.textContent).toBe('to');
  expect(group.querySelector('.range-field-summary')?.textContent).toBe('1,000 ports');
  expect(last.getAttribute('aria-describedby')).toContain(
    group.querySelector('.range-field-summary')?.id ?? 'no summary',
  );
  expect(screen.queryByRole('alert')).toBeNull();
});

it('counts the ports again once a field is left', () => {
  const { group, last } = open();

  fireEvent.change(last, { target: { value: '3009' } });
  fireEvent.blur(last);

  expect(group.querySelector('.range-field-summary')?.textContent).toBe('10 ports');
});

it.each([
  ['first', { min: Number.NaN, max: 3999 }],
  ['last', { min: 3000, max: Number.NaN }],
] as const)('asks for the %s port once the other is set, and marks it', (missing, range) => {
  const { first, last } = open(range);
  const [empty, set] = missing === 'first' ? [first, last] : [last, first];

  expect(screen.getByRole('alert').textContent).toBe(
    `Set the ${missing} port too, or clear both for the default range.`,
  );
  expect(empty.getAttribute('aria-invalid')).toBe('true');
  expect(set.hasAttribute('aria-invalid')).toBe(false);
  expect(empty.getAttribute('placeholder')).toBe(missing === 'first' ? '45000' : '45999');
});

it.each([
  [{ min: 4000, max: 3999 }, "The first port can't be above the last."],
  [{ min: 3000, max: 4000 }, 'Use 1,000 ports at most.'],
])('says what is wrong with the pair under both fields (%j)', (range, problem) => {
  const { first, last } = open(range);
  const alert = screen.getByRole('alert');

  expect(alert.textContent).toBe(problem);
  expect(first.getAttribute('aria-invalid')).toBe('true');
  expect(last.getAttribute('aria-describedby')).toContain(alert.id);
});

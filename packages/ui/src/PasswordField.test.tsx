/** @vitest-environment happy-dom */
import { describe, expect, test } from 'bun:test';

import { screen } from '@testing-library/react';
import { renderComponent } from '@visor/testing/render.fixture';
import { useState } from 'react';

import { PasswordField } from './PasswordField';

const ControlledField = ({
  showStrength = false,
  disallow,
}: {
  showStrength?: boolean;
  disallow?: string[];
}) => {
  const [value, setValue] = useState('');

  return (
    <PasswordField
      label="Password"
      description="12 to 128 characters."
      value={value}
      onChange={setValue}
      showStrength={showStrength}
      disallow={disallow}
    />
  );
};

describe('PasswordField', () => {
  test('toggles password visibility with accessible pressed state', async () => {
    const { user } = renderComponent(<ControlledField />);
    const input = screen.getByLabelText<HTMLInputElement>('Password');
    const toggle = screen.getByRole('button', { name: 'Show password' });

    expect(input.type).toBe('password');
    expect(toggle.getAttribute('aria-pressed')).toBe('false');

    await user.click(toggle);
    expect(input.type).toBe('text');
    expect(screen.getByRole('button', { name: 'Hide password' }).getAttribute('aria-pressed')).toBe(
      'true',
    );
  });

  test('renders advisory strength meter as the user types', async () => {
    const { user } = renderComponent(<ControlledField showStrength disallow={['chad']} />);

    expect(screen.queryByRole('meter')).toBeNull();

    const input = screen.getByLabelText('Password');

    await user.type(input, 'short');
    expect(
      screen.getByRole('meter', { name: 'Password strength' }).getAttribute('aria-valuenow'),
    ).toBe('0');

    await user.clear(input);
    await user.type(input, 'correct horse battery staple');
    expect(
      screen.getByRole('meter', { name: 'Password strength' }).getAttribute('aria-valuenow'),
    ).toBe('4');
  });
});

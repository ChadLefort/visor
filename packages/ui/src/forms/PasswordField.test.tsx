/** @vitest-environment happy-dom */
import { describe, expect, test } from 'bun:test';

import { screen } from '@testing-library/react';
import { renderComponent } from '@visor/testing/render.fixture';
import { useState } from 'react';
import { Form } from 'react-aria-components';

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
    expect(screen.getByRole('button', { name: 'Show password' }).getAttribute('aria-pressed')).toBe(
      'true',
    );
  });

  test('renders advisory strength meter, forwards disallow terms, and keeps hints outside role=meter', async () => {
    const { user } = renderComponent(<ControlledField showStrength disallow={['alex']} />);

    expect(screen.queryByRole('meter')).toBeNull();

    const input = screen.getByLabelText('Password');

    await user.type(input, 'short');

    const meter = screen.getByRole('meter', { name: 'Password strength' });
    const status = screen.getByRole('status');

    expect(meter.getAttribute('aria-valuenow')).toBe('0');
    expect(meter.contains(status)).toBe(false);
    expect(status.textContent).toBeTruthy();

    await user.clear(input);
    await user.type(input, 'alex-passphrase');
    expect(
      screen.getByRole('meter', { name: 'Password strength' }).getAttribute('aria-valuenow'),
    ).toBe('1');
    expect(screen.getByRole('status').textContent).toMatch(/name or username/i);

    await user.clear(input);
    await user.type(input, 'correct horse battery staple');
    expect(
      screen.getByRole('meter', { name: 'Password strength' }).getAttribute('aria-valuenow'),
    ).toBe('4');
  });
  test('keeps what was typed and never submits the form while it shows and hides', async () => {
    let submitted = false;

    const { user } = renderComponent(
      <Form
        onSubmit={(event) => {
          event.preventDefault();
          submitted = true;
        }}
      >
        <PasswordField label="Password" name="password" />
        <PasswordField label="Disabled password" name="disabled" isDisabled />
      </Form>,
    );

    const input = screen.getByLabelText<HTMLInputElement>('Password');
    const [toggle, disabledToggle] = screen.getAllByRole('button', { name: 'Show password' });

    expect(input.hasAttribute('data-bwignore')).toBe(false);
    expect(screen.getByLabelText<HTMLInputElement>('Disabled password').disabled).toBe(true);
    expect(disabledToggle?.hasAttribute('disabled')).toBe(true);

    await user.type(input, 'fixture password');
    await user.click(toggle);
    expect(input.type).toBe('text');
    expect(input.value).toBe('fixture password');
    await user.click(toggle);
    expect(input.type).toBe('password');
    expect(input.value).toBe('fixture password');
    expect(submitted).toBe(false);
  });
});

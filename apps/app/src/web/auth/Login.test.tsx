/** @vitest-environment happy-dom */
import { expect, it } from 'bun:test';

import { screen } from '@testing-library/react';
import { renderComponent } from '@visor/testing/render.fixture';

import { Login } from './Login';

it('names Visor once, in its typed name, and heads the form with Sign in', () => {
  renderComponent(<Login />);

  // The mark and the key beside the heading are decoration, so nothing reads them as images.
  expect(screen.queryAllByRole('img')).toEqual([]);
  expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Sign in');
  expect(screen.getAllByText('Visor')).toHaveLength(1);
});

it('labels the credential fields for password managers, and signs in only once both are filled', async () => {
  const { user } = renderComponent(<Login />);
  const username = screen.getByLabelText<HTMLInputElement>('Username');
  const password = screen.getByLabelText<HTMLInputElement>('Password');
  const submit = screen.getByRole('button', { name: 'Sign in' });

  expect(username).toMatchObject({
    required: true,
    autocomplete: 'username',
    minLength: 3,
    maxLength: 30,
  });
  expect(password).toMatchObject({
    required: true,
    type: 'password',
    autocomplete: 'current-password',
    maxLength: 128,
  });
  expect(submit.hasAttribute('disabled')).toBe(true);

  await user.type(username, 'owner');
  expect(submit.hasAttribute('disabled')).toBe(true);
  await user.type(password, 'a long enough passphrase');
  expect(submit.hasAttribute('disabled')).toBe(false);
});

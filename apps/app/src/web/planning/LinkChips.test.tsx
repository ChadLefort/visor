/** @vitest-environment happy-dom */
import { expect, mock, test } from 'bun:test';

import { screen } from '@testing-library/react';
import { renderComponent } from '@visor/testing/render.fixture';
import { Form } from 'react-aria-components';

import { WebLinkChip } from './LinkChips';

test('adding a web link inside an outer React Aria Form does not submit the outer form', async () => {
  const onAdd = mock((_url: string) => {});

  const onOuterSubmit = mock((event: React.SyntheticEvent) => {
    event.preventDefault();
  });

  const { user } = renderComponent(
    <Form onSubmit={onOuterSubmit}>
      <WebLinkChip onAdd={onAdd} isDisabled={false} />
    </Form>,
  );

  await user.click(screen.getByRole('button', { name: 'Add web link' }));
  await user.type(screen.getByRole('textbox', { name: 'Web link' }), '  https://example.com  ');
  await user.click(screen.getByRole('button', { name: 'Add link' }));

  expect(onAdd).toHaveBeenCalledTimes(1);
  expect(onAdd).toHaveBeenCalledWith('https://example.com');
  expect(onOuterSubmit).not.toHaveBeenCalled();

  await user.click(screen.getByRole('button', { name: 'Add web link' }));
  await user.type(screen.getByRole('textbox', { name: 'Web link' }), 'https://visor.dev{Enter}');

  expect(onAdd).toHaveBeenCalledTimes(2);
  expect(onAdd).toHaveBeenLastCalledWith('https://visor.dev');
  expect(onOuterSubmit).not.toHaveBeenCalled();

  await user.click(screen.getByRole('button', { name: 'Add web link' }));
  await user.type(screen.getByRole('textbox', { name: 'Web link' }), 'javascript:alert(1)');
  expect(screen.getByRole('button', { name: 'Add link' }).hasAttribute('disabled')).toBe(true);
});

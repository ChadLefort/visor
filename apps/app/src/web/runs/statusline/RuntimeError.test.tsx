/** @vitest-environment happy-dom */
import { expect, it, mock } from 'bun:test';

import { screen } from '@testing-library/react';
import { renderComponent } from '@visor/testing/render.fixture';

import { RuntimeError } from './RuntimeError';

const props = {
  title: 'Model list unavailable',
  description: 'Your selected model is unchanged.',
  message: 'The model catalog request failed.',
};

it('keeps the error readable, its technical details folded, and retries when asked', async () => {
  const retry = mock(() => {});
  const { user } = renderComponent(<RuntimeError {...props} onRetry={retry} />);
  const alert = screen.getByRole('alert');
  const details = screen.getByText('Error details').closest('details');

  expect(alert.textContent).toStartWith('Model list unavailableYour selected model is unchanged.');
  expect(alert.getAttribute('aria-busy')).toBe('false');
  expect(details?.open).toBe(false);
  expect(details?.textContent).toContain('The model catalog request failed.');

  await user.click(screen.getByRole('button', { name: 'Retry' }));
  expect(retry).toHaveBeenCalledTimes(1);
});

it('holds retry while it runs, and offers none for settings writes', async () => {
  const retry = mock(() => {});

  const { user, rerender } = renderComponent(
    <RuntimeError {...props} onRetry={retry} isRetrying />,
  );

  const button = screen.getByRole('button', { name: 'Retrying…' });

  expect(screen.getByRole('alert').getAttribute('aria-busy')).toBe('true');
  expect(button.hasAttribute('disabled')).toBe(true);
  await user.click(button);
  expect(retry).not.toHaveBeenCalled();

  rerender(<RuntimeError {...props} />);
  expect(screen.queryByRole('button')).toBeNull();
});

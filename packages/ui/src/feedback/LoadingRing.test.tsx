/** @vitest-environment happy-dom */
import { expect, it } from 'bun:test';

import { renderComponent } from '@visor/testing/render.fixture';

import { LoadingRing } from './LoadingRing';

it('names the ring when it stands for the work and hides it beside words that do', () => {
  const { container, getByRole } = renderComponent(
    <>
      <LoadingRing label="Running" />
      <LoadingRing />
    </>,
  );

  const [named, beside] = container.querySelectorAll('.loading-ring');

  expect(getByRole('img', { name: 'Running' }).isSameNode(named ?? null)).toBe(true);
  expect(beside?.getAttribute('aria-hidden')).toBe('true');
});

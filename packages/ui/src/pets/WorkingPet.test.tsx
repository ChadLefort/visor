/** @vitest-environment happy-dom */
import { expect, it } from 'bun:test';

import { waitFor } from '@testing-library/react';
import { renderComponent } from '@visor/testing/render.fixture';

import { WorkingRows } from './WorkingPet.fixture';

it('running Claude, Codex and Copilot rows show an animated pet with a still frame for less motion, others the spinner', async () => {
  renderComponent(<WorkingRows />);

  await waitFor(() =>
    expect(
      [...document.querySelectorAll('[data-row]')].map((row) =>
        row.querySelector('.working-pet')
          ? 'pet'
          : row.querySelector('.loading-ring')
            ? 'spinner'
            : 'none',
      ),
    ).toEqual(['pet', 'pet', 'pet', 'pet', 'pet', 'spinner']),
  );

  const sources = [...document.querySelectorAll<HTMLSourceElement>('.working-pet source')];

  expect(sources).toHaveLength(5);
  expect(
    sources.every(
      (source) =>
        source.media === '(prefers-reduced-motion: reduce)' && source.srcset.endsWith('.png'),
    ),
  ).toBe(true);
});

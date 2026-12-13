/** @vitest-environment happy-dom */
import { expect, it } from 'bun:test';

import { LOADING_RING } from '@visor/brand/loading-ring';
import { toneColor } from '@visor/brand/mascot';
import { MASCOT_STEEL } from '@visor/brand/mascot-mark';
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

it('lights the pupil only once the pull is full', () => {
  const { container } = renderComponent(
    <>
      <LoadingRing size={28} progress={0.5} />
      <LoadingRing size={28} progress={1} />
      <LoadingRing size={28} />
    </>,
  );

  const pupils = [...container.querySelectorAll<SVGCircleElement>('.loading-ring-pupil')].map(
    (pupil) => pupil.style.fill,
  );

  expect(pupils).toEqual([toneColor('glowdim', 'currentColor'), 'currentColor', 'currentColor']);
});

it("holds the mascot's lens only from the size with room for it", () => {
  const { container } = renderComponent(
    <>
      <LoadingRing size={LOADING_RING.lensFrom - 1} />
      <LoadingRing size={LOADING_RING.lensFrom} />
    </>,
  );

  const lenses = [...container.querySelectorAll('.loading-ring')].map(
    (ring) => ring.querySelectorAll(`circle[fill="${MASCOT_STEEL.void}"]`).length,
  );

  expect(lenses).toEqual([0, 1]);
});

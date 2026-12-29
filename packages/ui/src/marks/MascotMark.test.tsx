/** @vitest-environment happy-dom */
import { expect, it } from 'bun:test';

import { renderComponent } from '@visor/testing/render.fixture';

import { MascotMark } from './MascotMark';

it('names the mark when it stands alone and hides it beside a label', () => {
  const { container, getByRole } = renderComponent(
    <>
      <MascotMark label="Visor" />
      <MascotMark />
    </>,
  );

  const [logo, beside] = container.querySelectorAll('svg');

  expect(getByRole('img', { name: 'Visor' }).isSameNode(logo ?? null)).toBe(true);
  expect(beside?.getAttribute('aria-hidden')).toBe('true');
});

it('clips the pupil to the lens at any size', () => {
  const { container } = renderComponent(<MascotMark size={128} />);
  const mark = container.querySelector('svg');
  const pupil = mark?.querySelector('.mascot-pupil');

  expect(mark?.getAttribute('width')).toBe('128');
  expect(pupil?.parentElement?.getAttribute('clip-path')).toBe(
    `url(#${mark?.querySelector('clipPath')?.id})`,
  );
});

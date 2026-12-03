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

it('keeps the pupil inside the lens wherever it looks', () => {
  const { container } = renderComponent(<MascotMark size={128} look={{ x: -2, y: 3 }} />);
  const mark = container.querySelector('svg');
  // `.mascot-pupil` is the mark's public hook: CSS and `look` move it.
  const pupil = mark?.querySelector<SVGGElement>('.mascot-pupil');

  expect(mark?.getAttribute('width')).toBe('128');
  expect(pupil?.style.transform).toBe('translate(-2px, 3px)');
  expect(pupil?.parentElement?.getAttribute('clip-path')).toBe(
    `url(#${mark?.querySelector('clipPath')?.id})`,
  );
});

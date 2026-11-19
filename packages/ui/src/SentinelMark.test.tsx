/** @vitest-environment happy-dom */
import { expect, it } from 'bun:test';

import { renderComponent } from '@visor/testing/render.fixture';

import { SentinelMark } from './SentinelMark';

it('names the mark when it stands alone and hides it beside a label', () => {
  const { container, getByRole } = renderComponent(
    <>
      <SentinelMark label="Visor" />
      <SentinelMark />
    </>,
  );

  const [logo, beside] = container.querySelectorAll('svg');

  expect(getByRole('img', { name: 'Visor' }).isSameNode(logo ?? null)).toBe(true);
  expect(beside?.getAttribute('aria-hidden')).toBe('true');
});

it('keeps the pupil inside the lens wherever it looks', () => {
  const { container } = renderComponent(<SentinelMark size={128} look={{ x: -2, y: 3 }} />);
  const mark = container.querySelector('svg');
  // `.sentinel-pupil` is the mark's public hook: CSS and `look` move it.
  const pupil = mark?.querySelector<SVGGElement>('.sentinel-pupil');

  expect(mark?.getAttribute('width')).toBe('128');
  expect(pupil?.style.transform).toBe('translate(-2px, 3px)');
  expect(pupil?.parentElement?.getAttribute('clip-path')).toBe(
    `url(#${mark?.querySelector('clipPath')?.id})`,
  );
});

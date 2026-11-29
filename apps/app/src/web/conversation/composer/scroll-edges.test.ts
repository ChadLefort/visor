/** @vitest-environment happy-dom */
import { expect, test } from 'bun:test';

import { restoreAfterTest } from '@visor/testing/render.fixture';

import { markScrollEdges } from './scroll-edges';

// happy-dom does no layout, so the row's geometry is set by hand.
const row = (content = 300) => {
  const element = document.createElement('div');

  restoreAfterTest(() => element.remove());

  const geometry = { scrollLeft: 0, clientWidth: 100, scrollWidth: content };

  for (const [name, value] of Object.entries(geometry)) {
    Object.defineProperty(element, name, { value, writable: true });
  }

  return element;
};

const ends = (element: HTMLElement) => ({
  before: element.hasAttribute('data-more-before'),
  after: element.hasAttribute('data-more-after'),
});

test('a row that overflows fades only at the end with more past it, as it scrolls', () => {
  const element = row();
  const stop = markScrollEdges(element);

  restoreAfterTest(() => stop?.());

  expect(ends(element)).toEqual({ before: false, after: true });

  element.scrollLeft = 100;
  element.dispatchEvent(new Event('scroll'));

  expect(ends(element)).toEqual({ before: true, after: true });

  element.scrollLeft = 200;
  element.dispatchEvent(new Event('scroll'));

  expect(ends(element)).toEqual({ before: true, after: false });
});

test('a row that fits fades at neither end', () => {
  const element = row(100);
  const stop = markScrollEdges(element);

  restoreAfterTest(() => stop?.());

  expect(ends(element)).toEqual({ before: false, after: false });
});

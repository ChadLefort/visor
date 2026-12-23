/** @vitest-environment happy-dom */
import { beforeEach, expect, it, spyOn } from 'bun:test';

import { act } from '@testing-library/react';
import { renderComponent } from '@visor/testing/render.fixture';

import { themeCache } from '../themes/cache';
import { awakeScene } from './awake.fixture';
import { MascotHero } from './MascotHero';

const { onScreen, pass, reduceMotion } = awakeScene();

beforeEach(() => {
  spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(128);
});

const hopping = (container: HTMLElement) =>
  container
    .querySelector('.mascot-hop')
    ?.getAnimations()
    .some(({ playState }) => playState === 'running');

it('hops when something starts to need the owner', () => {
  const { container, rerender } = renderComponent(<MascotHero />);

  onScreen();
  expect(hopping(container)).toBe(false);

  rerender(<MascotHero perked />);
  pass(200);
  expect(hopping(container)).toBe(true);
});

it('has no canvas for the dots around it once they are off', () => {
  themeCache.setState({ dots: true });

  const { container } = renderComponent(<MascotHero />);

  expect(container.querySelectorAll('canvas')).toHaveLength(2);
  act(() => themeCache.setState({ dots: false }));
  expect(container.querySelectorAll('canvas')).toHaveLength(1);
});

it('stays put while it is off screen, and under reduced motion', () => {
  const { container, rerender } = renderComponent(<MascotHero />);

  rerender(<MascotHero perked />);
  expect(hopping(container)).toBe(false);

  rerender(<MascotHero />);
  reduceMotion();
  onScreen();
  rerender(<MascotHero perked />);
  expect(hopping(container)).toBe(false);
});

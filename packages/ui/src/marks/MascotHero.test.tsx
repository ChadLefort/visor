/** @vitest-environment happy-dom */
import { expect, it } from 'bun:test';

import { renderComponent } from '@visor/testing/render.fixture';

import { awakeScene } from './awake.fixture';
import { MascotHero } from './MascotHero';

const { onScreen, pass, reduceMotion } = awakeScene();

const hopping = (container: HTMLElement) =>
  container
    .querySelector('.mascot-hop')
    ?.getAnimations()
    .some(({ playState }) => playState === 'running');

it('hops when something starts to need the owner', () => {
  const { container, rerender } = renderComponent(<MascotHero size={128} />);

  onScreen();
  expect(hopping(container)).toBe(false);

  rerender(<MascotHero size={128} perked />);
  pass(200);
  expect(hopping(container)).toBe(true);
});

it('stays put while it is off screen, and under reduced motion', () => {
  const { container, rerender } = renderComponent(<MascotHero size={128} />);

  rerender(<MascotHero size={128} perked />);
  expect(hopping(container)).toBe(false);

  rerender(<MascotHero size={128} />);
  reduceMotion();
  onScreen();
  rerender(<MascotHero size={128} perked />);
  expect(hopping(container)).toBe(false);
});

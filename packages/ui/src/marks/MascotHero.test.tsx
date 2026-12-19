/** @vitest-environment happy-dom */
import { expect, it, spyOn } from 'bun:test';

import { renderComponent } from '@visor/testing/render.fixture';

import { awakeScene, pupilOf } from './awake.fixture';
import { MascotHero } from './MascotHero';

const { onScreen, pass, reduceMotion } = awakeScene();

const floating = (container: HTMLElement) =>
  container
    .querySelector('.mascot-hop')
    ?.getAnimations()
    .some(({ playState }) => playState === 'running');

it('floats only while it is on screen', () => {
  const { container } = renderComponent(<MascotHero size={128} />);

  expect(floating(container)).toBe(false);

  onScreen();
  expect(floating(container)).toBe(true);
});

it('perks up, looking up wide-eyed, when something starts to need the owner', () => {
  spyOn(Math, 'random').mockReturnValue(0.5);

  const { container, rerender } = renderComponent(<MascotHero size={128} />);
  const mark = container.querySelector('svg');

  onScreen();
  rerender(<MascotHero size={128} perked />);
  pass(200);
  expect(pupilOf(container)).toBe('translate(0 -2)');
  expect(mark?.hasAttribute('data-dilated')).toBe(true);

  pass(1100);
  expect(pupilOf(container)).toBe('translate(0 0)');
  expect(mark?.hasAttribute('data-dilated')).toBe(false);
});

it('neither floats nor perks under reduced motion', () => {
  reduceMotion();

  const { container, rerender } = renderComponent(<MascotHero size={128} />);

  onScreen();
  rerender(<MascotHero size={128} perked />);
  pass(200);
  expect(floating(container)).toBe(false);
  expect(pupilOf(container)).toBe('translate(0 0)');
  expect(container.querySelector('svg')?.hasAttribute('data-dilated')).toBe(false);
});

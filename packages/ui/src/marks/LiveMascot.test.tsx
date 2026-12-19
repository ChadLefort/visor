/** @vitest-environment happy-dom */
import { expect, it, spyOn } from 'bun:test';

import { act } from '@testing-library/react/pure';
import { renderComponent } from '@visor/testing/render.fixture';

import { awakeScene, pupilOf } from './awake.fixture';
import { LiveMascot } from './LiveMascot';

const { onScreen, pass, reduceMotion } = awakeScene();

it('blinks after a quiet spell while idle, and widens its eye on other spells', () => {
  const roll = spyOn(Math, 'random').mockReturnValue(0);
  const { container } = renderComponent(<LiveMascot />);
  const mark = container.querySelector('svg');
  const lid = container.querySelector('.mascot-lid');

  onScreen();
  pass(2399);
  expect(lid?.getAnimations()).toHaveLength(0);

  pass(1);
  expect(lid?.getAnimations()).toHaveLength(1);

  roll.mockReturnValue(0.95);
  pass(5400);
  expect(mark?.hasAttribute('data-dilated')).toBe(true);

  pass(700);
  expect(mark?.hasAttribute('data-dilated')).toBe(false);
});

it('looks around while it listens and comes back to the middle when it stops', () => {
  spyOn(Math, 'random').mockReturnValue(0);

  const { container, rerender } = renderComponent(<LiveMascot state="listening" />);

  onScreen();
  pass(1000);
  expect(pupilOf(container)).toBe('translate(-3 -2)');

  rerender(<LiveMascot state="idle" />);
  pass(1000);
  expect(pupilOf(container)).toBe('translate(0 0)');
});

it('rests while its tab is hidden', () => {
  spyOn(Math, 'random').mockReturnValue(0);

  const { container } = renderComponent(<LiveMascot state="speaking" />);
  const mark = container.querySelector('svg');
  const hidden = spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');

  onScreen();
  expect(mark?.hasAttribute('data-awake')).toBe(false);

  hidden.mockReturnValue('visible');
  act(() => {
    document.dispatchEvent(new Event('visibilitychange'));
  });
  expect(mark?.hasAttribute('data-awake')).toBe(true);

  hidden.mockReturnValue('hidden');
  act(() => {
    document.dispatchEvent(new Event('visibilitychange'));
  });
  pass(1000);
  expect(mark?.hasAttribute('data-awake')).toBe(false);
  expect(pupilOf(container)).toBe('translate(0 0)');
});

it('holds still under reduced motion, whatever its state', () => {
  reduceMotion();

  const { container, rerender } = renderComponent(<LiveMascot state="listening" />);
  const lid = container.querySelector('.mascot-lid');

  onScreen();

  for (const state of ['listening', 'thinking', 'speaking', 'idle'] as const) {
    rerender(<LiveMascot state={state} />);
    pass(6000);
    expect(pupilOf(container)).toBe('translate(0 0)');
    expect(lid?.getAnimations()).toHaveLength(0);
    expect(container.querySelector('.mascot-pupil')?.getAnimations()).toHaveLength(0);
  }
});

it('scans side to side while it thinks', () => {
  const { container } = renderComponent(<LiveMascot state="thinking" />);
  const pupil = container.querySelector('.mascot-pupil');

  expect(pupil?.getAnimations()).toHaveLength(0);

  onScreen();
  expect(pupil?.getAnimations()).toHaveLength(1);
});

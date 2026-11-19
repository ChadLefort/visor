/** @vitest-environment happy-dom */
import { afterEach, expect, it } from 'bun:test';

import { cleanup, render } from '@testing-library/react';

import { LaunchIntro } from './LaunchIntro';

afterEach(() => {
  cleanup();
  document.head.replaceChildren();
});

it('leaves nothing behind in a browser tab, where the intro never plays', () => {
  const { container } = render(<LaunchIntro />);

  expect(container.querySelector('.launch-intro')).toBeNull();
});

it('stays while the intro shows, until it fades out', () => {
  const sheet = document.createElement('style');

  sheet.textContent = 'div.launch-intro { display: grid }';
  document.head.append(sheet);

  const { container } = render(<LaunchIntro />);

  expect(container.querySelector('.launch-intro')).not.toBeNull();
});

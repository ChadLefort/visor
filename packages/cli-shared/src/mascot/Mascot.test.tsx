import { afterEach, expect, test } from 'bun:test';

import { setRendererCapabilities } from '@opentui/core/testing';
import { testRender } from '@opentui/react/test-utils';
import { closePopup, PagePopups, showPopup } from '@visor/cli-shared/popup/page-popups';
import { Popup } from '@visor/cli-shared/popup/Popup';
import { act } from 'react';

import { glancing } from './gaze';
import { MarkPicture, Mascot } from './Mascot';

const SIZE = { width: 40, height: 24 };
const GREETING = 'Hello';

let done: (() => void) | undefined;

afterEach(() => act(() => done?.()));

const openMascot = async ({ images, rows = 12 }: { images: boolean; rows?: number }) => {
  let setup!: Awaited<ReturnType<typeof testRender>>;

  await act(async () => {
    setup = await testRender(
      <box>
        <Mascot rows={rows} gazeAt={glancing} Picture={MarkPicture} />
        <text>{GREETING}</text>
        <PagePopups />
      </box>,
      SIZE,
    );

    setRendererCapabilities(setup.renderer, { kitty_graphics: images });
    setup.renderer.emit('capabilities', setup.renderer.capabilities);
  });

  done = () => setup.renderer.destroy();

  return {
    dots: async () => {
      await act(setup.renderOnce);

      return /[\u2801-\u28FF]/u.test(setup.captureCharFrame());
    },
    greetingRow: () =>
      setup
        .captureCharFrame()
        .split('\n')
        .findIndex((line) => line.includes(GREETING)),
  };
};

test('the eye is dots in a terminal without images', async () => {
  const page = await openMascot({ images: false });

  expect(await page.dots()).toBe(true);
});

test('the eye is an image where the terminal shows one, and dots while a popup dims the page', async () => {
  const page = await openMascot({ images: true });

  expect(await page.dots()).toBe(false);

  const row = page.greetingRow();

  act(() =>
    showPopup(
      <Popup title="Your name" width={20}>
        <text>Sam</text>
      </Popup>,
    ),
  );

  expect(await page.dots()).toBe(true);
  expect(page.greetingRow()).toBe(row);

  act(closePopup);
  expect(await page.dots()).toBe(false);
});

test('a page too short for the eye goes without it', async () => {
  const page = await openMascot({ images: false, rows: 7 });

  expect(await page.dots()).toBe(false);
});

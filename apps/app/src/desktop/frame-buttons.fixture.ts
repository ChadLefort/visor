import type { Locator, Page } from '@playwright/test';

import { type DesktopFrameButtons, FRAME_BUTTONS } from './interactions';

// macOS draws the window's close, minimise and zoom buttons as 12px circles, 20px apart.
const SIZE = 12;
const PITCH = 20;
const COLORS = ['#ff5f57', '#febc2e', '#28c840'];

/** The box the Mac window's three buttons fill at `spot`. */
export const frameButtonsBox = (spot: DesktopFrameButtons) => ({
  ...FRAME_BUTTONS[spot],
  width: PITCH * 2 + SIZE,
  height: SIZE,
});

/**
 * What in `root` meets the window's buttons at `spot`: anything that covers only part of them, so its
 * edge or border runs through them, and any text, icon or control on them at all.
 */
export const crowdingFrameButtons = (root: Locator, spot: DesktopFrameButtons) =>
  root.evaluate((element, box) => {
    const meets = (rect: DOMRect) =>
      rect.width > 0 &&
      rect.height > 0 &&
      rect.left < box.x + box.width &&
      rect.right > box.x &&
      rect.top < box.y + box.height &&
      rect.bottom > box.y;

    const covers = (rect: DOMRect) =>
      rect.left <= box.x &&
      rect.right >= box.x + box.width &&
      rect.top <= box.y &&
      rect.bottom >= box.y + box.height;

    const content = (node: Element) =>
      node.matches('a, button, input, svg, img, [role]') ||
      Array.from(node.childNodes).some(
        (child) => child.nodeType === Node.TEXT_NODE && child.textContent?.trim(),
      );

    return [element, ...element.querySelectorAll('*')]
      .filter((node) => {
        const rect = node.getBoundingClientRect();

        return (
          node.checkVisibility({ visibilityProperty: true }) &&
          meets(rect) &&
          (!covers(rect) || content(node))
        );
      })
      .map((node) => `${node.localName}.${node.getAttribute('class') ?? ''}`);
  }, frameButtonsBox(spot));

/** Draws the window's buttons over the page at `spot`, as the Mac app shows them, for screenshots. */
export const drawFrameButtons = (page: Page, spot: DesktopFrameButtons) =>
  page.evaluate(
    ({ x, y, size, pitch, colors }) => {
      const layer = document.createElement('div');

      layer.style.cssText = 'position: fixed; inset: 0; pointer-events: none; z-index: 2147483647';

      for (const [index, color] of colors.entries()) {
        const button = document.createElement('span');

        button.style.cssText = `position: absolute; left: ${x + index * pitch}px; top: ${y}px; width: ${size}px; height: ${size}px; border-radius: 50%; background: ${color}`;
        layer.append(button);
      }

      document.body.append(layer);
    },
    { ...FRAME_BUTTONS[spot], size: SIZE, pitch: PITCH, colors: COLORS },
  );

import { expect, test } from 'bun:test';

import { DMG_BACKGROUND, DMG_WINDOW } from './dmg-background';

test("the files dmgbuild adds sit outside the window, on the background's far corner", () => {
  for (const [x = 0, y = 0] of DMG_WINDOW.hidden) {
    expect(x > DMG_WINDOW.width && x < DMG_BACKGROUND.width).toBe(true);
    expect(y > DMG_WINDOW.height && y < DMG_BACKGROUND.height).toBe(true);
  }
});

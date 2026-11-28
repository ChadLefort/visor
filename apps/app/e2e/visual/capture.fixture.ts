import type { Page } from '@playwright/test';
import { DEMO_NOW } from '@visor/app/src/demo/clock';

/**
 * Set only in the pinned Linux container (`e2e/container.ts` and the E2E workflow). Fonts
 * render differently on macOS, so baselines are made and compared nowhere else.
 */
export const VISUAL = process.env.VISOR_E2E_VISUAL === '1';

export const OUTSIDE_CONTAINER =
  'Visual baselines are made and compared only in the pinned Linux container. Run `bun run e2e:visual`, which needs Docker.';

/** Freezes the page's clock at the demo's instant; call before the page loads. */
export const freezeClock = (page: Page) => page.clock.setFixedTime(DEMO_NOW);

/** Waits until every font the page asked for has loaded, so text never captures in a fallback. */
export const fontsLoaded = (page: Page) =>
  page.evaluate(async () => {
    await document.fonts.ready;
  });

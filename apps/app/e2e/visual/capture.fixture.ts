import type { Page } from '@playwright/test';
import { DEMO_NOW } from '@visor/testing/demo/demo-clock';

/**
 * Set only in the pinned Linux container (`e2e/container.ts` and the E2E workflow). Fonts
 * render differently on macOS, so baselines are made and compared nowhere else.
 */
export const VISUAL = process.env.VISOR_E2E_VISUAL === '1';

export const OUTSIDE_CONTAINER =
  'Visual baselines are made and compared only in the pinned Linux container. Run `bun run e2e:visual`, which needs Docker.';

export const THEMES = ['one-dark', 'github-light'] as const;

export const freezeClock = (page: Page) => page.clock.setFixedTime(DEMO_NOW);

// Keep random picks like Home's greeting on their first everyday line.
export const firstPicks = (page: Page) =>
  page.addInitScript(() => {
    let step = 0;

    Math.random = () => {
      step = (step + 1) % 1_000_000;

      return (step - 1) * 1e-9;
    };
  });

export const fontsLoaded = (page: Page) =>
  page.evaluate(async () => {
    await document.fonts.ready;
  });

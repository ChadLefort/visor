import type { Page } from 'playwright';

import type { FrameShots } from './frame';

/** Must match DEMO_NOW in apps/app/src/demo/clock.ts. */
export const DEMO_NOW = '2036-03-03T09:30:00Z';

export type Demo = {
  origin: string;
  repository: string;
  stop: () => Promise<void>;
  frame?: FrameShots;
};

export type Shot = {
  name: string;
  demo: 'seeded' | 'fresh' | 'site' | 'frame';
  screen?: 'frame';
  usesFrame?: boolean;
  now?: string;
  file?: string;
  path: (demo: Demo) => string;
  prepare?: (page: Page, demo: Demo) => Promise<void>;
  /**
   * GitHub and Jira fixtures and connection codes are stamped with the real time, so their pages
   * keep the real clock; the rest freeze at the demo's instant, where its calendar and todos are.
   */
  realClock?: boolean;
};

export const visible = (page: Page, text: string | RegExp) =>
  page.getByText(text).first().waitFor({ state: 'visible' });

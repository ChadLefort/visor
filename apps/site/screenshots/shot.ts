import type { Page } from 'playwright';

import type { FrameShots } from './frame';

/** The instant the demo seeds around, as apps/app/e2e/clock.ts has it. */
export const DEMO_NOW = '2036-03-03T09:30:00Z';

export type Demo = {
  origin: string;
  repository: string;
  stop: () => Promise<void>;
  /** The wall frame's stand-in Visor, while a shot that wants it runs. */
  frame?: FrameShots;
};

export type Shot = {
  name: string;
  /**
   * Which demo it's taken from: a fresh one for setup, the seeded one for the docs, a seeded one
   * of the site's own, since its shots start chats and change the theme, or the wall frame's own.
   */
  demo: 'seeded' | 'fresh' | 'site' | 'frame';
  /** Taken on the wall frame's 1280 by 800 touch screen rather than a desktop window. */
  screen?: 'frame';
  /** Needs the wall frame's stand-in Visor running beside its demo (./frame.ts). */
  usesFrame?: boolean;
  /** The instant the page's clock stops at, in place of the demo's. */
  now?: string;
  /** Where it's written under apps/site/src; the docs' screenshots folder by default. */
  file?: string;
  path: (demo: Demo) => string;
  /** What to wait for, or do, once the page has hydrated. */
  prepare?: (page: Page, demo: Demo) => Promise<void>;
  /**
   * GitHub and Jira fixtures and connection codes are stamped with the real time, so their pages
   * keep the real clock; the rest freeze at the demo's instant, where its calendar and to-dos are.
   */
  realClock?: boolean;
};

export const visible = (page: Page, text: string | RegExp) =>
  page.getByText(text).first().waitFor({ state: 'visible' });

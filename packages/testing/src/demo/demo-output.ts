const BANNER = 'Visor demo: ';

export const demoBanner = (origin: string) => `${BANNER}${origin}`;

// oxlint-disable-next-line visor/comments -- Playwright's webServer wait
// Playwright's webServer wait makes an environment variable of each named group.
export const demoBannerPattern = (group = 'origin') =>
  new RegExp(`^${BANNER}(?<${group}>http:\\S+)$`, 'm');

export const DEMO_IDLE = 'Visor demo is idle.';

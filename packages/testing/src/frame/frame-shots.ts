// oxlint-disable-next-line visor/comments -- apps/frame/shots.ts serves the frame for the site's screenshots and prints where on this line
const BANNER = 'Frame shots: ';

export const frameShotsBanner = (url: string) => `${BANNER}${url}`;

export const frameShotsPattern = new RegExp(`^${BANNER}(?<url>\\S+)$`);

// oxlint-disable-next-line visor/comments -- the frame's stand-in Visor (apps/frame/src/testing/server.fixture.ts) signs in whoever sends it
export const FRAME_OWNER_COOKIE = { name: 'visor_owner', value: 'fixture-owner' } as const;

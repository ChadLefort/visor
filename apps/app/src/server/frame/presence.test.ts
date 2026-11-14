import { describe, expect, test } from 'bun:test';

import { createFramePresence } from './presence';

describe('frame presence', () => {
  test('a frame is online while a stream is open, and shows what it said', () => {
    const presence = createFramePresence();

    expect(presence.of('a')).toEqual({ online: false });

    const first = presence.open('a', '2.0.2');
    const second = presence.open('a', undefined);

    presence.show('a', 'home');
    expect(presence.of('a')).toEqual({ online: true, app: '2.0.2', showing: 'home' });

    first();
    expect(presence.of('a').online).toBe(true);
    second();
    expect(presence.of('a')).toEqual({ online: false, app: '2.0.2' });

    // A frame that isn't streaming can't claim a screen.
    presence.show('a', 'weather');
    expect(presence.of('a')).toEqual({ online: false, app: '2.0.2' });
  });
});

import { describe, expect, test } from 'bun:test';

import { createFramePresence } from './presence';

describe('frame presence', () => {
  test('a frame is online while a stream is open, and shows what it said', () => {
    const presence = createFramePresence();

    expect(presence.of('a')).toEqual({ online: false });

    const first = presence.open('a', { app: '2.0.2' });
    const second = presence.open('a');

    presence.show('a', 'home');
    expect(presence.of('a')).toEqual({ online: true, app: '2.0.2', showing: 'home' });

    first();
    expect(presence.of('a').online).toBe(true);
    second();
    expect(presence.of('a')).toEqual({ online: false, app: '2.0.2' });

    presence.show('a', 'weather');
    expect(presence.of('a')).toEqual({ online: false, app: '2.0.2' });
  });

  test('a frame’s build and signer come with its version, and a new stream replaces them', () => {
    const presence = createFramePresence();
    const signer = 'a'.repeat(64);

    const authorities = ['b'.repeat(64)];

    presence.open('a', { app: '2.0.2', build: 20_002, signer, authorities })();
    expect(presence.of('a')).toEqual({
      online: false,
      app: '2.0.2',
      build: 20_002,
      signer,
      authorities,
    });

    const web = presence.open('a');

    expect(presence.of('a')).toEqual({ online: true, app: '2.0.2' });
    web();

    presence.open('a', { app: '2.1.0' });
    expect(presence.of('a')).toEqual({ online: true, app: '2.1.0' });
  });
});

import { afterEach, describe, expect, test, vi } from 'bun:test';

import { FRAME_GATES } from '@visor/frame-shared/wire/frame';

import type { CameraView } from './connect';
import { createFeeds } from './feed';
import type { CameraFeed } from './feed';
import { INITIAL_CAMERA } from './signalling';

const fakeOpen = () => {
  const opened: { entity: string; view: CameraView; closed: boolean }[] = [];

  const open = (entity: string, view: CameraView) => {
    const entry = { entity, view, closed: false };

    opened.push(entry);

    return () => {
      entry.closed = true;
    };
  };

  return { open, opened };
};

const LINGER_MS = FRAME_GATES.cameraLingerMs;

afterEach(() => {
  vi.useRealTimers();
});

describe('camera feeds', () => {
  test('share one connection between the views of a camera', () => {
    const fake = fakeOpen();
    const feeds = createFeeds(fake.open);
    const card: CameraFeed[] = [];
    const takeover: CameraFeed[] = [];

    feeds.watch('camera.door', (feed) => card.push(feed));
    feeds.watch('camera.door', (feed) => takeover.push(feed));
    expect(fake.opened).toHaveLength(1);

    fake.opened[0]?.view.onState({ ...INITIAL_CAMERA, phase: 'playing', connection: 'connected' });
    expect(card.at(-1)?.state.phase).toBe('playing');
    expect(takeover.at(-1)?.state.phase).toBe('playing');
  });

  test('stay connected a while after the last view goes, so a quick return reuses it', () => {
    vi.useFakeTimers();

    const fake = fakeOpen();
    const feeds = createFeeds(fake.open);

    feeds.watch('camera.door', () => {})();
    vi.advanceTimersByTime(LINGER_MS - 1);

    const back = feeds.watch('camera.door', () => {});

    vi.advanceTimersByTime(LINGER_MS);
    expect(fake.opened).toHaveLength(1);
    expect(fake.opened[0]?.closed).toBe(false);

    back();
    vi.advanceTimersByTime(LINGER_MS - 1);
    expect(fake.opened[0]?.closed).toBe(false);
    vi.advanceTimersByTime(1);
    expect(fake.opened[0]?.closed).toBe(true);

    feeds.watch('camera.door', () => {});
    expect(fake.opened).toHaveLength(2);
  });

  test('start over on retry, telling every view', () => {
    const fake = fakeOpen();
    const feeds = createFeeds(fake.open);
    const seen: CameraFeed[] = [];

    feeds.watch('camera.door', (feed) => seen.push(feed));
    fake.opened[0]?.view.onState({ ...INITIAL_CAMERA, phase: 'failed', error: 'Nest said no' });
    feeds.retry('camera.door');

    expect(fake.opened).toHaveLength(2);
    expect(fake.opened[0]?.closed).toBe(true);
    expect(seen.at(-1)).toEqual({ state: INITIAL_CAMERA, stream: undefined });
  });
});

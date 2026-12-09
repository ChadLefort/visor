import { afterEach, expect, test, vi } from 'bun:test';

import { FRAME_CAMERA_LIMITS } from '@visor/shared/frame/frame-camera';
import type { FrameCameraEvent } from '@visor/shared/frame/frame-camera';

import { createFrameCameras } from './camera';

afterEach(() => {
  vi.useRealTimers();
});

const fixture = () => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });

  const closed: string[] = [];
  let offers = 0;

  const cameras = createFrameCameras({
    source: {
      config: async () => ({ iceServers: [] }),
      offer: async () => {
        const id = `S${(offers += 1)}`;

        return { candidate: async () => {}, close: () => closed.push(id) };
      },
    },
    allowed: () => true,
  });

  return {
    closed,
    start: () => cameras.start('frame-1', 'camera.front_door', 'v=0 offer'),
    follow: (session: string) => {
      const heard: FrameCameraEvent[] = [];
      const follower = { heard, ended: false };

      cameras.session('frame-1', session).follow({
        send: (event) => heard.push(event),
        end: () => {
          follower.ended = true;
        },
      });

      return follower;
    },
  };
};

test('a session nobody follows ends once the frame has had its time to follow it', async () => {
  const f = fixture();

  await f.start();
  vi.advanceTimersByTime(FRAME_CAMERA_LIMITS.followMs - 1);
  expect(f.closed).toEqual([]);

  vi.advanceTimersByTime(1);
  expect(f.closed).toEqual(['S1']);
});

test('a followed session runs until its time is up, then tells its follower why it ended', async () => {
  const f = fixture();
  const follower = f.follow(await f.start());

  vi.advanceTimersByTime(FRAME_CAMERA_LIMITS.sessionMs - 1);
  expect(f.closed).toEqual([]);
  expect(follower.ended).toBe(false);

  vi.advanceTimersByTime(1);
  expect(follower.heard).toEqual([{ event: 'closed', data: { reason: 'expired' } }]);
  expect(follower.ended).toBe(true);
  expect(f.closed).toEqual(['S1']);
});

import { describe, expect, test } from 'bun:test';

import type { FrameUpdatePush } from '@visor/shared/frame/frame-update';

import { createFrameUpdates } from './updates';

const push: FrameUpdatePush = {
  versionCode: 7,
  versionName: '0.0.7',
  size: 8523,
  sha256: 'a'.repeat(64),
  reinstall: false,
};

describe('frame updates', () => {
  test('reach only the frame they’re sent to, while it listens', () => {
    const updates = createFrameUpdates(() => 0);
    const heard: string[] = [];
    const stop = updates.listen('a', () => heard.push('a'));

    updates.listen('b', () => heard.push('b'));
    expect(updates.send('a', push, 5)).toBe(true);
    expect(heard).toEqual(['a']);
    stop();
    expect(updates.send('a', push, 5)).toBe(false);
    expect(updates.send('c', push, 5)).toBe(false);
  });

  test('follow the frame’s reports, and end installed when it comes back newer', () => {
    const updates = createFrameUpdates(() => 0);

    updates.listen('a', () => {});
    updates.send('a', push, 5);
    updates.report('a', { versionCode: 7, state: 'downloading' });
    updates.report('a', { versionCode: 8, state: 'failed' });
    expect(updates.of('a')).toMatchObject({ state: 'downloading' });

    // A reconnect on the old build is no install.
    updates.built('a', 5);
    expect(updates.of('a')).toMatchObject({ state: 'downloading' });
    updates.built('a', 7);
    expect(updates.of('a')).toMatchObject({ state: 'installed' });
    updates.report('a', { versionCode: 7, state: 'waiting' });
    expect(updates.of('a')).toMatchObject({ state: 'installed' });
  });

  test('take a reinstall’s reconnect as installed, unless the frame then says it failed', () => {
    const updates = createFrameUpdates(() => 0);

    updates.listen('a', () => {});
    updates.send('a', { ...push, reinstall: true }, 7);
    updates.built('a', 7);
    expect(updates.of('a')).toMatchObject({ state: 'sent' });
    updates.report('a', { versionCode: 7, state: 'waiting' });
    updates.built('a', 7);
    expect(updates.of('a')).toMatchObject({ state: 'installed' });
    updates.report('a', { versionCode: 7, state: 'failed', reason: 'Cancelled on the frame' });
    expect(updates.of('a')).toMatchObject({ state: 'failed', reason: 'Cancelled on the frame' });
  });
});

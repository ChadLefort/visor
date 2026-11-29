import { describe, expect, test } from 'bun:test';

import { frameUpdateRefusal } from './frame-update';
import type { FrameApp } from './frame-update';

const signer = 'a'.repeat(64);

const app: FrameApp = {
  versionCode: 20_100,
  versionName: '2.1.0',
  size: 2_000_000,
  sha256: 'b'.repeat(64),
  signer,
  uploadedAt: '2026-11-14T09:00:00.000Z',
};

const frame = { online: true, build: 20_002, signer };

describe('whether Visor’s APK can go to a frame', () => {
  test('a newer build signed by the same key goes to an online frame', () => {
    expect(frameUpdateRefusal(frame, app)).toBeUndefined();
  });

  test('says why anything else can’t', () => {
    expect(frameUpdateRefusal(frame, undefined)).toContain('APK first');
    expect(frameUpdateRefusal({ online: true }, app)).toContain('hasn’t said which build');
    expect(frameUpdateRefusal({ ...frame, signer: 'c'.repeat(64) }, app)).toContain('same key');
    expect(frameUpdateRefusal({ ...frame, build: 30_000 }, app)).toContain('older');
    expect(frameUpdateRefusal({ ...frame, online: false }, app)).toContain('offline');
  });

  test('the same version goes only as a reinstall, and an older one never', () => {
    const same = { ...frame, build: app.versionCode };

    expect(frameUpdateRefusal(same, app)).toContain('already runs');
    expect(frameUpdateRefusal(same, app, true)).toBeUndefined();
    expect(frameUpdateRefusal({ ...frame, build: 30_000 }, app, true)).toContain('older');
  });
});

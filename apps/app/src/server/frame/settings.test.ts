import { describe, expect, test } from 'bun:test';

import { DEFAULT_FRAME_LAYOUT } from '@visor/frame-shared/wire/frame';
import type { FrameCard, FrameLayout } from '@visor/frame-shared/wire/frame';

import { createMemorySecretRows } from '~/server/database/secret-rows';

import { createFrameSettings } from './settings';

const NIGHT = { start: '22:00', end: '07:00' };

const withHome = (cards: FrameCard[]): FrameLayout => {
  const layout: FrameLayout = structuredClone(DEFAULT_FRAME_LAYOUT);

  return {
    ...layout,
    tabs: layout.tabs.map((tab) => (tab.id === 'home' ? { ...tab, pages: [{ cards }] } : tab)),
  };
};

const homeCards = (layout: FrameLayout) =>
  layout.tabs.find((tab) => tab.id === 'home')?.pages[0]?.cards;

describe('frame settings', () => {
  test("a camera view sets ringing on each of that camera's cards, and tells the listeners", async () => {
    const settings = createFrameSettings(createMemorySecretRows()('frame-settings'));
    let heard = 0;

    settings.subscribe(() => heard++);
    await settings.save({
      layout: withHome([
        { id: 'door', kind: 'camera', entity: 'camera.door', x: 0, y: 1, w: 6, h: 4 },
        { id: 'garage', kind: 'camera', entity: 'camera.garage', x: 6, y: 1, w: 6, h: 4 },
      ]),
    });

    await settings.cameraRing('camera.door', false);
    expect(homeCards((await settings.read()).layout)?.map((card) => card.ring)).toEqual([
      false,
      undefined,
    ]);

    await settings.cameraRing('camera.door', true);
    expect(homeCards((await settings.read()).layout)?.[0]).not.toHaveProperty('ring');
    expect(heard).toBe(3);
  });

  test('start from the default layout, and pin what entity cards show', async () => {
    const settings = createFrameSettings(createMemorySecretRows()('frame-settings'));

    expect((await settings.read()).layout).toEqual(DEFAULT_FRAME_LAYOUT);

    await settings.save({
      layout: withHome([
        { id: 'a', kind: 'entity', entity: 'light.a', x: 0, y: 1, w: 4, h: 2 },
        { id: 'cam', kind: 'camera', entity: 'camera.door', x: 4, y: 1, w: 6, h: 4 },
      ]),
    });

    expect(settings.pinned()).toEqual(['light.a']);
    expect(settings.cameras()).toEqual(['camera.door']);
  });

  test('tidy what a layout saves: inside the grid, below the header, no overlaps', async () => {
    const settings = createFrameSettings(createMemorySecretRows()('frame-settings'));

    const saved = await settings.save({
      layout: withHome([
        { id: 'a', kind: 'entity', entity: 'light.a', x: 14, y: 0, w: 4, h: 2 },
        { id: 'b', kind: 'entity', entity: 'light.b', x: 13, y: 1, w: 2, h: 2 },
        { id: 'a', kind: 'entity', entity: 'light.c', x: 0, y: 5, w: 2, h: 2 },
        { id: 'd', kind: 'entity', entity: 'light.a', x: 0, y: 8, w: 2, h: 2 },
        { id: 'e', kind: 'entity', x: 6, y: 8, w: 2, h: 2 },
      ]),
    });

    expect(homeCards(saved.layout)).toEqual([
      { id: 'a', kind: 'entity', entity: 'light.a', x: 12, y: 1, w: 4, h: 2 },
    ]);
  });

  test('a saved record keeps its layout, and one the schema refuses is not read', async () => {
    const layout = withHome([
      { id: 'lights', kind: 'entity', entity: 'light.office', x: 0, y: 1, w: 4, h: 2 },
    ]);

    const rows = createMemorySecretRows({
      'frame-settings': { photoSeconds: 30, night: NIGHT, layout },
      broken: { photoSeconds: 30, night: NIGHT, layout: { scale: 'gigantic' } },
    });

    const read = await createFrameSettings(rows('frame-settings')).read();

    expect(homeCards(read.layout)?.map((card) => card.id)).toEqual(['lights']);
    expect(read.photoOrder).toBe('album');
    await expect(createFrameSettings(rows('broken')).read()).rejects.toThrow(
      'Frame settings could not be read.',
    );
  });

  test("brightness keeps the frame's own by day until one is chosen, and a stored one reads back", async () => {
    const rows = createMemorySecretRows({
      'frame-settings': { photoSeconds: 30, night: NIGHT, brightness: { day: 70, night: 4 } },
      broken: { photoSeconds: 30, night: NIGHT, brightness: { day: 0, night: 4 } },
    });

    const fresh = createFrameSettings(createMemorySecretRows()('frame-settings'));

    expect((await fresh.read()).brightness).toEqual({ night: 5 });
    expect((await fresh.save({ brightness: { day: 40, night: 5 } })).brightness).toEqual({
      day: 40,
      night: 5,
    });
    expect((await fresh.save({ photoSeconds: 12 })).brightness).toEqual({ day: 40, night: 5 });
    expect((await createFrameSettings(rows('frame-settings')).read()).brightness).toEqual({
      day: 70,
      night: 4,
    });
    await expect(createFrameSettings(rows('broken')).read()).rejects.toThrow(
      'Frame settings could not be read.',
    );
  });

  test('the photo source changes only when sent, and an album saved before it reads as that album', async () => {
    const album = '11111111-1111-4111-8111-111111111111';

    const rows = createMemorySecretRows({
      'frame-settings': { photoSeconds: 30, night: NIGHT, album },
      broken: { photoSeconds: 30, night: NIGHT, source: { kind: 'favorites' } },
    });

    const saved = createFrameSettings(rows('frame-settings'));

    expect((await saved.read()).source).toEqual({ kind: 'album', id: album });
    expect((await saved.save({ source: { kind: 'recent' } })).source).toEqual({ kind: 'recent' });
    expect((await saved.save({ photoSeconds: 12 })).source).toEqual({ kind: 'recent' });
    expect(await rows('frame-settings').read()).not.toHaveProperty('album');
    expect(await createFrameSettings(rows('frame-settings')).read()).toMatchObject({
      source: { kind: 'recent' },
    });
    expect(await saved.save({ source: null })).not.toHaveProperty('source');
    await expect(createFrameSettings(rows('broken')).read()).rejects.toThrow(
      'Frame settings could not be read.',
    );
  });

  test('the photo order changes only when sent', async () => {
    const settings = createFrameSettings(createMemorySecretRows()('frame-settings'));

    expect((await settings.save({ photoOrder: 'shuffle' })).photoOrder).toBe('shuffle');
    expect((await settings.save({ photoSeconds: 12 })).photoOrder).toBe('shuffle');
  });

  test('reads a retired random photo order as shuffle', async () => {
    const row = createMemorySecretRows()('frame-settings');

    await row.write({
      photoSeconds: 30,
      night: { start: '22:00', end: '07:00' },
      photoOrder: 'random',
    });

    expect((await createFrameSettings(row).read()).photoOrder).toBe('shuffle');
  });
});

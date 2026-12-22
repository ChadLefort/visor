import { describe, expect, test } from 'bun:test';

import * as z from 'zod/mini';

import { FRAME_ICON_NAMES } from '../icons/icon-names';
import { DEFAULT_FRAME_LAYOUT, FrameLayoutSchema } from '../wire/frame';
import type { FrameCard, FrameCardKind } from '../wire/frame';
import {
  addCard,
  addPage,
  addTab,
  cardLook,
  cardPresets,
  cardVariant,
  changeTab,
  clockLabel,
  dragCard,
  dropCard,
  findIcons,
  iconLabel,
  IDLE_SCREEN,
  moveTabs,
  moveToPage,
  orderPages,
  removePage,
  removeTab,
  screenCards,
  withCards,
} from './editor';
import fixtures from './editor.fixtures.json';

const layout = () => z.parse(FrameLayoutSchema, DEFAULT_FRAME_LAYOUT);

describe('shared frame editor fixtures', () => {
  test('dragCard matches every fixture case', () => {
    for (const item of fixtures.dragCard) {
      const cards = item.cards as FrameCard[];
      const card = cards.find((entry) => entry.id === item.cardId)!;

      const moved = dragCard(
        cards,
        card,
        { dx: item.dx, dy: item.dy },
        item.mode as 'move' | 'resize',
        { idle: item.idle, center: item.center },
      );

      expect({ x: moved.x, y: moved.y, w: moved.w, h: moved.h }, item.name).toEqual(item.expected);
    }
  });

  test('dropCard matches every fixture case', () => {
    for (const item of fixtures.dropCard) {
      const placed = dropCard(item.cards as FrameCard[], item.card as FrameCard, item.drawn, {
        idle: item.idle,
        center: item.center,
      });

      if (item.expected === null) {
        expect(placed, item.name).toBeUndefined();
      } else {
        expect(placed && { x: placed.x, y: placed.y }, item.name).toEqual(item.expected);
      }
    }
  });

  test('addCard matches every fixture case', () => {
    for (const item of fixtures.addCard) {
      const added = addCard(
        item.cards as FrameCard[],
        {
          kind: item.kind as FrameCardKind,
          ...('entity' in item && item.entity ? { entity: item.entity } : {}),
        },
        item.idle,
      );

      if (item.expected === null) {
        expect(added, item.name).toBeUndefined();
      } else {
        expect(
          added && { id: added.id, x: added.x, y: added.y, w: added.w, h: added.h },
          item.name,
        ).toEqual(item.expected);
      }
    }
  });

  test('cardLook and cardVariant match every fixture case', () => {
    for (const item of fixtures.cardVariant) {
      const card = item.card as FrameCard;

      expect(cardLook(card)).toBe(item.look as ReturnType<typeof cardLook>);
      expect(cardVariant(card)).toBe(item.variant);
    }
  });

  test('findIcons matches every fixture case and lists all icons when empty', () => {
    for (const item of fixtures.iconSearch) {
      expect(findIcons(item.query), item.query).toEqual(
        item.expected as (typeof FRAME_ICON_NAMES)[number][],
      );
    }

    expect(findIcons('')).toEqual([...FRAME_ICON_NAMES]);
    expect(iconLabel('sofa')).toBe('Living room, sofa, couch');
  });
});

describe('tabs, pages and presets', () => {
  test('offers card presets for entity domains and kinds', () => {
    expect(
      cardPresets({ kind: 'entity', entity: 'climate.hall' }).map(({ w, h }) => [w, h]),
    ).toEqual([
      [3, 2],
      [6, 2],
      [6, 5],
    ]);
  });

  test('adds, renames, reorders and removes tabs, capping at max and keeping one', () => {
    const added = addTab(addTab(addTab(layout())));

    expect(added.tabs.map((tab) => tab.id)).toEqual([
      'today',
      'calendar',
      'home',
      'weather',
      'tab-1',
      'tab-2',
    ]);
    expect(changeTab(added, 'tab-1', { title: 'Cameras' }).tabs[4]?.title).toBe('Cameras');
    expect(moveTabs(added, new Set(['weather']), 'today', 'before').tabs[0]?.id).toBe('weather');
    expect(moveTabs(added, new Set(['today']), 'tab-2', 'after').tabs.at(-1)?.id).toBe('today');

    const one = { ...layout(), tabs: layout().tabs.slice(0, 1) };

    expect(removeTab(one, 'today').tabs).toHaveLength(1);
    expect(removeTab(added, 'home').tabs.map((tab) => tab.id)).not.toContain('home');
  });

  test('adds, reorders, moves cards across, and removes pages', () => {
    const withTwo = addPage(layout(), 'today');
    const card = screenCards(withTwo, 'today', 0)[0];

    if (!card) throw new Error('expected card');

    const moved = moveToPage(withTwo, 'today', card, 0, 1);

    expect(moved).toBeDefined();

    if (!moved) throw new Error('expected moved layout');

    expect(screenCards(moved, 'today', 1)).toHaveLength(1);

    const reordered = orderPages(moved, 'today', [1, 0]);

    expect(screenCards(reordered, 'today', 0)).toHaveLength(1);
    expect(removePage(reordered, 'today', 0).tabs[0]?.pages).toHaveLength(1);
    expect(withCards(layout(), IDLE_SCREEN, []).idle).toEqual([]);
  });

  test('reads night times as 12-hour clock times', () => {
    expect(clockLabel('22:00')).toBe('10 PM');
    expect(clockLabel('07:30')).toBe('7:30 AM');
    expect(clockLabel('00:00')).toBe('12 AM');
    expect(clockLabel('12:15')).toBe('12:15 PM');
  });
});

/** @vitest-environment happy-dom */
import { afterEach, expect, it, spyOn, vi } from 'bun:test';

import { restoreAfterTest } from '@visor/testing/render.fixture';

import { guardTouchTaps, trackScrollActivity } from './scroll-activity';

afterEach(() => vi.useRealTimers());

const regions = () => {
  const sidebar = document.createElement('nav');
  const timeline = document.createElement('main');

  document.body.append(sidebar, timeline);
  restoreAfterTest(() => {
    sidebar.remove();
    timeline.remove();
  });

  return { sidebar, timeline };
};

// A scroll event doesn't bubble, so the document hears a nested region's only by capturing it.
const scroll = (target: EventTarget) => target.dispatchEvent(new Event('scroll'));
const scrolling = (element: Element | null) => element?.classList.contains('is-scrolling');

it('marks only the region that scrolls, until it has rested', () => {
  vi.useFakeTimers();

  const { sidebar, timeline } = regions();
  const dispose = trackScrollActivity(document, 5);

  scroll(sidebar);
  expect(scrolling(sidebar)).toBe(true);
  expect(scrolling(timeline)).toBe(false);

  scroll(timeline);
  scroll(sidebar);
  vi.advanceTimersByTime(4);
  expect(scrolling(sidebar)).toBe(true);
  vi.advanceTimersByTime(1);
  expect([scrolling(sidebar), scrolling(timeline)]).toEqual([false, false]);

  dispose();
  scroll(sidebar);
  expect(scrolling(sidebar)).toBe(false);
});

it('marks the page itself when the document scrolls, and clears every mark when it stops tracking', () => {
  vi.useFakeTimers();

  const { sidebar } = regions();
  const dispose = trackScrollActivity(document, 5);

  scroll(document);
  scroll(sidebar);
  expect(scrolling(document.scrollingElement)).toBe(true);
  dispose();
  expect([scrolling(document.scrollingElement), scrolling(sidebar)]).toEqual([false, false]);
  expect(vi.getTimerCount()).toBe(0);
});

// oxlint-disable-next-line visor/comments -- browser pointercancel eats the following click
// Touches on a row of a list, each at a moment the test picks. A lift that stops the press ends
// it with a pointercancel and eats the click that follows.
const touches = () => {
  const list = document.createElement('ul');
  const row = document.createElement('li');
  let now = 0;

  list.append(row);
  document.body.append(list);

  const dispose = guardTouchTaps(document);
  const clock = spyOn(performance, 'now').mockImplementation(() => now);

  restoreAfterTest(() => {
    clock.mockRestore();
    dispose();
    list.remove();
  });

  // oxlint-disable-next-line visor/comments -- happy-dom doesn't model trusted events
  // A real finger's events are trusted, which happy-dom doesn't model.
  const touch = (type: string, id: number, x: number, y: number) => {
    const event = new PointerEvent(type, {
      bubbles: true,
      pointerId: id,
      pointerType: 'touch',
      isPrimary: true,
      clientX: x,
      clientY: y,
    });

    Object.defineProperty(event, 'isTrusted', { value: true });
    row.dispatchEvent(event);
  };

  const at = (ms: number) => {
    now = ms;
  };

  return {
    down: (ms: number, id: number, x: number, y: number) => {
      at(ms);
      touch('pointerdown', id, x, y);
    },
    move: (id: number, x: number, y: number) => touch('pointermove', id, x, y),
    lift: (ms: number, id: number) => {
      let cancelled = false;

      const cancel = () => {
        cancelled = true;
      };

      at(ms);
      row.addEventListener('pointercancel', cancel);
      touch('pointerup', id, 0, 0);
      row.removeEventListener('pointercancel', cancel);

      const clicked = row.dispatchEvent(
        new MouseEvent('click', { bubbles: true, cancelable: true }),
      );

      return { cancelled, clicked };
    },
    scroll: (ms: number) => {
      at(ms);
      scroll(list);
    },
  };
};

const PRESSED = { cancelled: false, clicked: true };
const STOPPED = { cancelled: true, clicked: false };

it('taps when the finger stays put on a still list', () => {
  const { down, move, lift } = touches();

  down(10_000, 1, 10, 10);
  move(1, 14, 16);

  expect(lift(10_080, 1)).toEqual(PRESSED);
});

it('a touch that catches a list still coasting from a flick only stops it', () => {
  const { down, move, lift, scroll: coast } = touches();

  down(10_000, 1, 10, 300);
  move(1, 10, 100);
  lift(10_060, 1);

  coast(10_400);
  down(10_440, 2, 10, 200);

  expect(lift(10_480, 2)).toEqual(STOPPED);

  down(11_000, 3, 10, 200);

  expect(lift(11_050, 3)).toEqual(PRESSED);
});

it('a finger that slides along the list is not a tap', () => {
  const { down, move, lift } = touches();

  down(10_000, 1, 10, 10);
  move(1, 12, 30);

  expect(lift(10_100, 1)).toEqual(STOPPED);
});

it("ignores the page's own scrolling long after any touch, like following a reply", () => {
  const { down, lift, scroll: follow } = touches();

  follow(10_000);
  down(10_040, 1, 10, 10);

  expect(lift(10_080, 1)).toEqual(PRESSED);
});

/** @jest-environment happy-dom */
import { afterEach, expect, it, jest } from 'bun:test';

import { restoreAfterTest } from '@visor/testing/render.fixture';

import {
  noteScroll,
  tapState,
  touchDown,
  touchMove,
  touchUp,
  trackScrollActivity,
} from './scroll-activity';

afterEach(() => jest.useRealTimers());

// Two scrolling regions on the page, gone after the test.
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
  jest.useFakeTimers();

  const { sidebar, timeline } = regions();
  const dispose = trackScrollActivity(document, 5);

  scroll(sidebar);
  expect(scrolling(sidebar)).toBe(true);
  expect(scrolling(timeline)).toBe(false);

  scroll(timeline);
  scroll(sidebar);
  jest.advanceTimersByTime(4);
  expect(scrolling(sidebar)).toBe(true);
  jest.advanceTimersByTime(1);
  expect([scrolling(sidebar), scrolling(timeline)]).toEqual([false, false]);

  dispose();
  scroll(sidebar);
  expect(scrolling(sidebar)).toBe(false);
});

it('marks the page itself when the document scrolls, and clears every mark when it stops tracking', () => {
  jest.useFakeTimers();

  const { sidebar } = regions();
  const dispose = trackScrollActivity(document, 5);

  scroll(document);
  scroll(sidebar);
  expect(scrolling(document.scrollingElement)).toBe(true);
  dispose();
  expect([scrolling(document.scrollingElement), scrolling(sidebar)]).toEqual([false, false]);
  expect(jest.getTimerCount()).toBe(0);
});

const setup = () => {
  const state = tapState();
  const list = {} as Element;
  const row = {} as Element;

  return { state, list, path: [row, list] };
};

it('taps when the finger stays put on a still list', () => {
  const { state, path } = setup();

  touchDown(state, { id: 1, x: 10, y: 10 }, path, 10_000);
  touchMove(state, { id: 1, x: 14, y: 16 });

  expect(touchUp(state, 1, 10_080)).toBe(true);
});

it('a touch that catches a list still coasting from a flick only stops it', () => {
  const { state, list, path } = setup();

  touchDown(state, { id: 1, x: 10, y: 300 }, path, 10_000);
  touchMove(state, { id: 1, x: 10, y: 100 });
  touchUp(state, 1, 10_060);

  noteScroll(state, list, 10_400);
  touchDown(state, { id: 2, x: 10, y: 200 }, path, 10_440);

  expect(touchUp(state, 2, 10_480)).toBe(false);

  touchDown(state, { id: 3, x: 10, y: 200 }, path, 11_000);

  expect(touchUp(state, 3, 11_050)).toBe(true);
});

it('a finger that slides along the list is not a tap', () => {
  const { state, path } = setup();

  touchDown(state, { id: 1, x: 10, y: 10 }, path, 10_000);
  touchMove(state, { id: 1, x: 12, y: 30 });

  expect(touchUp(state, 1, 10_100)).toBe(false);
});

it("ignores the page's own scrolling long after any touch, like following a reply", () => {
  const { state, list, path } = setup();

  noteScroll(state, list, 10_000);
  touchDown(state, { id: 1, x: 10, y: 10 }, path, 10_040);

  expect(touchUp(state, 1, 10_080)).toBe(true);
});

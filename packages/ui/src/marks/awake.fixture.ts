import { afterEach, beforeEach, vi } from 'bun:test';

import { act } from '@testing-library/react/pure';

export const awakeScene = () => {
  const scene = { reduced: false };
  const sightings = new Set<(entries: { isIntersecting: boolean }[]) => void>();
  const { IntersectionObserver: realObserver, matchMedia: realMatchMedia } = window;

  beforeEach(() => {
    scene.reduced = false;
    vi.useFakeTimers();
    window.matchMedia = (query: string) =>
      ({
        matches: query.includes('reduce') && scene.reduced,
        addEventListener: () => {},
        removeEventListener: () => {},
      }) as unknown as MediaQueryList;

    window.IntersectionObserver = class {
      constructor(private readonly seen: (entries: { isIntersecting: boolean }[]) => void) {}

      observe = () => sightings.add(this.seen);

      disconnect = () => sightings.delete(this.seen);
    } as unknown as typeof IntersectionObserver;
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    sightings.clear();
    window.matchMedia = realMatchMedia;
    window.IntersectionObserver = realObserver;
  });

  return {
    reduceMotion: () => {
      scene.reduced = true;
    },
    onScreen: () => {
      act(() => {
        for (const seen of sightings) seen([{ isIntersecting: true }]);
      });
    },
    pass: (ms: number) => {
      act(() => {
        vi.advanceTimersByTime(ms);
      });
    },
  };
};

export const pupilOf = (container: HTMLElement) =>
  container.querySelector('.mascot-pupil')?.getAttribute('transform') ?? 'translate(0 0)';

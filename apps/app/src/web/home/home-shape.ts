import { hasFields, isBoolean, latest, persistedStore } from '@visor/ui/state/persisted';
import { useEffect } from 'react';
import { useStore } from 'zustand';

/**
 * Home under its greeting as it last showed on this device, so its skeleton takes the same room: the
 * lines, and how tall each card was where they stack, each as tall as what it shows.
 */
type HomeShape = {
  /** Home Assistant read the weather, so its line showed. */
  weather: boolean;
  /** How many lines the day's summary took, or 0 with nothing to say. */
  summary: number;
  /** Each stacked card's height in px, in reading order. */
  cards: number[];
};

// A summary of what needs the owner and their next meeting wraps to two lines at most, three on the
// narrowest phone.
const MOST_LINES = 3;

const isHeights = (value: unknown) =>
  Array.isArray(value) &&
  value.every((height) => typeof height === 'number' && Number.isFinite(height) && height >= 0);

const isLines = (value: unknown) =>
  typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= MOST_LINES;

// Until Home has shown once, a line of summary and no weather, as most homes show, and cards as tall
// as their rows.
const shape = persistedStore<HomeShape>({
  key: 'visor:home:shape',
  defaults: { weather: false, summary: 1, cards: [] },
  accept: (value): value is HomeShape =>
    hasFields<HomeShape>(value, { weather: isBoolean, summary: isLines, cards: isHeights }),
});

const remember = (next: Partial<HomeShape>) => {
  const current = latest(shape);

  if (
    Object.entries(next).some(
      ([key, value]) => JSON.stringify(current[key as keyof HomeShape]) !== JSON.stringify(value),
    )
  )
    shape.setState(next);
};

export const useHomeShape = () => useStore(shape);

/**
 * Keeps how tall each card in `grid` is while it's given, and again whenever the stack changes
 * height, as it does when a card comes, goes or grows, or the web font lands.
 */
export const useRememberCardHeights = (grid: HTMLElement | null) => {
  useEffect(() => {
    if (!grid) return;

    // As laid out, to the hundredth of a pixel, which a transform partway through an animation
    // doesn't change.
    const observer = new ResizeObserver(() =>
      remember({
        cards: [...grid.children].map(
          (card) => Math.round(Number.parseFloat(getComputedStyle(card).height) * 100) / 100,
        ),
      }),
    );

    observer.observe(grid);

    return () => observer.disconnect();
  }, [grid]);
};

/** Remembers whether the weather showed, once its read has settled. */
export const useRememberWeather = (shown: boolean | undefined) => {
  useEffect(() => {
    if (shown !== undefined) remember({ weather: shown });
  }, [shown]);
};

/** Remembers that the summary had nothing to say, and so took no room. */
export const useRememberNoSummary = (empty: boolean) => {
  useEffect(() => {
    if (empty) remember({ summary: 0 });
  }, [empty]);
};

/**
 * Keeps how many lines `summary` wraps to, and again whenever its size changes, like when the web
 * font lands or the window narrows. A ref callback.
 */
export const rememberSummaryLines = (summary: HTMLElement | null) => {
  if (!summary) return;

  const read = () => {
    const height = summary.getBoundingClientRect().height;
    const line = Number.parseFloat(getComputedStyle(summary).lineHeight);

    // Hidden, or without layout as in a unit test, it has no lines to count.
    if (!height || !line) return;

    remember({ summary: Math.min(MOST_LINES, Math.max(1, Math.round(height / line))) });
  };

  read();

  if (typeof ResizeObserver !== 'function') return;

  const observer = new ResizeObserver(read);

  observer.observe(summary);

  return () => observer.disconnect();
};

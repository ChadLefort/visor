import { hasFields, isBoolean, latest, persistedStore } from '@visor/ui/state/persisted';
import { useEffect } from 'react';
import { useStore } from 'zustand';

type HomeShape = {
  weather: boolean;
  summary: number;
};

export const MOST_LINES = 3;

const isLines = (value: unknown) =>
  typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= MOST_LINES;

const shape = persistedStore<HomeShape>({
  key: 'visor:home:shape',
  defaults: { weather: false, summary: 1 },
  accept: (value): value is HomeShape =>
    hasFields<HomeShape>(value, { weather: isBoolean, summary: isLines }),
});

const remember = (next: Partial<HomeShape>) => {
  const current = latest(shape);

  if (Object.entries(next).some(([key, value]) => current[key as keyof HomeShape] !== value))
    shape.setState(next);
};

export const useHomeShape = () => useStore(shape);

export const useRememberWeather = (shown: boolean | undefined) => {
  useEffect(() => {
    if (shown !== undefined) remember({ weather: shown });
  }, [shown]);
};

export const useRememberNoSummary = (empty: boolean) => {
  useEffect(() => {
    if (empty) remember({ summary: 0 });
  }, [empty]);
};

/** A ref callback that keeps how many lines `summary` wraps to, again whenever its size changes. */
export const rememberSummaryLines = (summary: HTMLElement | null) => {
  if (!summary) return;

  const read = () => {
    const height = summary.getBoundingClientRect().height;
    const line = Number.parseFloat(getComputedStyle(summary).lineHeight);

    if (!height || !line) return;

    remember({ summary: Math.min(MOST_LINES, Math.max(1, Math.round(height / line))) });
  };

  read();

  if (typeof ResizeObserver !== 'function') return;

  const observer = new ResizeObserver(read);

  observer.observe(summary);

  return () => observer.disconnect();
};

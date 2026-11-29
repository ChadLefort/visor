import { objectKeys } from '@visor/shared/object-keys';
import { latest, persistedStore } from '@visor/ui/state/persisted';
import { useEffect } from 'react';
import * as z from 'zod/mini';
import { useStore } from 'zustand';

export const MOST_LINES = 3;

const HomeShapeSchema = z.object({
  weather: z.boolean(),
  summary: z.int().check(z.nonnegative(), z.lte(MOST_LINES)),
});

type HomeShape = z.infer<typeof HomeShapeSchema>;

const shape = persistedStore<HomeShape>({
  key: 'visor:home:shape',
  defaults: { weather: false, summary: 1 },
  schema: z.partial(HomeShapeSchema),
});

const remember = (next: Partial<HomeShape>) => {
  const current = latest(shape);

  if (objectKeys(next).some((key) => current[key] !== next[key])) {
    shape.setState(next);
  }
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

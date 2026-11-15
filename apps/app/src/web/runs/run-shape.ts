import { useParams } from '@tanstack/react-router';
import { persistedStore } from '@visor/ui/state/persisted';
import { type RefObject, useEffect } from 'react';
import * as z from 'zod/mini';
import { useStore } from 'zustand';

import { sizeOf } from '@/web/shared/remembered-heights';

// What a run looked like the last times it showed on this device, so the next visit's skeleton has
// the same links in its header, the same stage and progress above the composer and the same
// sections in its details, each as tall as it was, and the run lands without moving.

/** The details panel's sections, as `data-details-section` names them. */
export const DETAILS_SECTIONS = [
  'details',
  'planning',
  'results',
  'artifacts',
  'session',
  'setup',
] as const;

export type DetailsSectionId = (typeof DETAILS_SECTIONS)[number];

/** Folded when they first show; every other section opens. */
const FOLDED: ReadonlySet<DetailsSectionId> = new Set(['results']);

export const opensFolded = (id: DetailsSectionId) => FOLDED.has(id);

const SectionSchema = z.object({ id: z.enum(DETAILS_SECTIONS), height: z.number() });

const RunShapeSchema = z.object({
  key: z.string(),
  chat: z.boolean(),
  /** The header's links' widths, in order. */
  links: z.optional(z.array(z.number())),
  /** The stage's banner over the composer, and the checklist and agents under it: 0 for none. */
  stage: z.optional(z.number()),
  progress: z.optional(z.number()),
  details: z.optional(z.array(SectionSchema)),
});

export type RunShape = z.infer<typeof RunShapeSchema>;

export type DetailsSection = z.infer<typeof SectionSchema>;

const RunShapesSchema = z.object({ runs: z.array(RunShapeSchema) });

type RunShapes = z.infer<typeof RunShapesSchema>;

/** Runs kept, newest first; the oldest drops off past it. */
const MOST_RUNS = 24;

const runShapes = persistedStore<RunShapes>({
  key: 'visor:runs:shapes',
  defaults: { runs: [] },
  accept: (value): value is RunShapes => RunShapesSchema.safeParse(value).success,
});

/** Keeps what showed of a run, over what it showed before; stores only when something changed. */
export const rememberRun = (shape: RunShape) => {
  const { runs } = runShapes.getState();
  const earlier = runs.find(({ key }) => key === shape.key);
  const next = { ...earlier, ...shape };

  if (runs[0]?.key === shape.key && JSON.stringify(next) === JSON.stringify(earlier)) return;

  runShapes.setState({
    runs: [next, ...runs.filter(({ key }) => key !== shape.key)].slice(0, MOST_RUNS),
  });
};

/**
 * The run's shape as this device last saw it, or, for a run it hasn't shown, the latest chat's or
 * ticket's, which is closer than any guess.
 */
export const useRunShape = (chat: boolean | undefined) => {
  const { key }: { key?: string } = useParams({ strict: false });

  return useStore(
    runShapes,
    ({ runs }) =>
      runs.find((run) => run.key === key) ??
      (chat === undefined ? undefined : runs.find((run) => run.chat === chat)),
  );
};

const height = (element: Element | null | undefined) => (element ? sizeOf(element) : 0);

// A section a person folded or opened shows as it first does on the next visit, so a run whose
// sections aren't as they opened keeps the details it had.
const detailsOf = (panel: Element) => {
  const sections: DetailsSection[] = [];

  for (const element of panel.querySelectorAll<HTMLElement>(':scope > [data-details-section]')) {
    const id = DETAILS_SECTIONS.find((name) => name === element.dataset.detailsSection);
    const open = !(element instanceof HTMLDetailsElement) || element.open;

    if (!id || open === opensFolded(id)) return undefined;

    if (height(element)) sections.push({ id, height: height(element) });
  }

  return sections;
};

/** What `run` shows now, of the parts that are in sight. */
const measure = (run: HTMLElement, key: string, chat: boolean): RunShape => {
  const links = run.querySelector(':scope > .run-header .ticket-links');
  const bottom = run.querySelector('.conversation-panel .conversation-bottom');
  const panel = run.querySelector('.desktop-run-details .evidence-panel');
  const details = panel && height(panel) > 0 ? detailsOf(panel) : undefined;

  return {
    key,
    chat,
    ...(links && {
      links: [...links.children].map((link) => sizeOf(link, 'width')),
    }),
    ...(bottom && {
      stage: height(bottom.querySelector(':scope > .stage-activity')),
      progress: height(bottom.querySelector(':scope > .conversation-progress')),
    }),
    ...(details && { details }),
  };
};

/** How long the run stays still before its shape is kept, so a streaming reply costs a timer. */
const QUIET_MS = 500;

/**
 * Keeps the run's shape once it has loaded and gone still, and again whenever it changes, for the
 * next visit's skeleton.
 */
export const useRememberRunShape = (
  root: RefObject<HTMLElement | null>,
  key: string,
  chat: boolean | undefined,
) => {
  useEffect(() => {
    const run = root.current;

    if (!run || chat === undefined) return;

    let timer: ReturnType<typeof setTimeout> | undefined;

    const keep = () => {
      // Still opening: the skeleton's shape isn't the run's.
      if (run.querySelector('[data-conversation-skeleton]')) return;

      rememberRun(measure(run, key, chat));
    };

    const observer = new MutationObserver(() => {
      clearTimeout(timer);
      timer = setTimeout(keep, QUIET_MS);
    });

    observer.observe(run, { childList: true, subtree: true });
    timer = setTimeout(keep, QUIET_MS);

    return () => {
      observer.disconnect();
      clearTimeout(timer);
    };
  }, [root, key, chat]);
};

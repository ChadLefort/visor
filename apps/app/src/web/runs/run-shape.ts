import { useParams } from '@tanstack/react-router';
import { useEffect } from 'react';
import type { RefObject } from 'react';
import * as z from 'zod/mini';
import { useStore } from 'zustand';

import { sizeOf } from '~/web/shared/element-size';
import { recentShapes } from '~/web/shared/remembered-heights';

const DETAILS_SECTIONS = [
  'details',
  'planning',
  'results',
  'artifacts',
  'session',
  'setup',
] as const;

export type DetailsSectionId = (typeof DETAILS_SECTIONS)[number];

const FOLDED: ReadonlySet<DetailsSectionId> = new Set(['results']);

export const opensFolded = (id: DetailsSectionId) => FOLDED.has(id);

const SectionSchema = z.object({ id: z.enum(DETAILS_SECTIONS), height: z.number() });

const RunShapeSchema = z.object({
  key: z.string(),
  chat: z.boolean(),
  runsIn: z.optional(z.string()),
  links: z.optional(z.array(z.number())),
  stage: z.optional(z.number()),
  progress: z.optional(z.number()),
  details: z.optional(z.array(SectionSchema)),
});

type RunShape = z.infer<typeof RunShapeSchema>;

export type DetailsSection = z.infer<typeof SectionSchema>;

const runShapes = recentShapes('visor:runs:shapes', RunShapeSchema);

export const useRunShape = (chat: boolean | undefined) => {
  const { key }: { key?: string } = useParams({ strict: false });

  return useStore(
    runShapes.store,
    ({ shapes }) =>
      shapes.find((run) => run.key === key) ??
      (chat === undefined ? undefined : shapes.find((run) => run.chat === chat)),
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

const measure = (run: HTMLElement, key: string, chat: boolean): RunShape => {
  const header = run.querySelector(':scope > [data-run-shape="header"]');
  const runsIn = header?.querySelector('[data-run-shape="runs-in"]')?.textContent;
  const links = header?.querySelector('[data-run-shape="links"]');
  const bottom = run.querySelector('[data-run-shape="bottom"]');
  const panel = run.querySelector('[data-run-shape="details"] [data-run-shape="evidence"]');
  const details = panel && height(panel) > 0 ? detailsOf(panel) : undefined;

  return {
    key,
    chat,
    ...(runsIn && { runsIn }),
    ...(links && {
      links: [...links.children].map((link) => sizeOf(link, 'width')),
    }),
    ...(bottom && {
      stage: height(bottom.querySelector(':scope > [data-run-shape="stage"]')),
      progress: height(bottom.querySelector(':scope > [data-run-shape="progress"]')),
    }),
    ...(details && { details }),
  };
};

const QUIET_MS = 500;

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
      if (run.querySelector('[data-conversation-skeleton]')) return;

      runShapes.remember(measure(run, key, chat));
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

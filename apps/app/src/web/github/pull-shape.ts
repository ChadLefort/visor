import { persistedStore } from '@visor/ui/state/persisted';
import { type RefObject, useEffect } from 'react';
import * as z from 'zod/mini';
import { useStore } from 'zustand';

import { observeEach, sizeOf } from '@/web/shared/remembered-heights';

// A pull request's conversation as it last showed on this device: the feed's cards and the column
// beside it, with which sections it had, like a stack, a Jira ticket or linked work, and how tall
// each was. The next visit's skeleton draws the same, so the page, and on a phone the conversation
// under the column, lands in place.

const AsideSectionSchema = z.object({
  /** Its heading as it showed. */
  title: z.string(),
  height: z.number(),
});

export type AsideSection = z.infer<typeof AsideSectionSchema>;

const PullShapeSchema = z.object({
  pull: z.string(),
  sections: z.optional(z.array(AsideSectionSchema)),
  /** The feed's cards' heights, the description first, without the reply box. */
  feed: z.optional(z.array(z.number())),
});

type PullShape = z.infer<typeof PullShapeSchema>;

const PullShapesSchema = z.object({ pulls: z.array(PullShapeSchema) });

type PullShapes = z.infer<typeof PullShapesSchema>;

/** Pull requests kept, newest first; the oldest drops off past it. */
const MOST_PULLS = 24;

const pullShapes = persistedStore<PullShapes>({
  key: 'visor:github:pull-shapes',
  defaults: { pulls: [] },
  accept: (value): value is PullShapes => PullShapesSchema.safeParse(value).success,
});

const remember = (shape: PullShape) => {
  const { pulls } = pullShapes.getState();
  const earlier = pulls.find(({ pull }) => pull === shape.pull);
  const next = { ...earlier, ...shape };

  if (pulls[0]?.pull === shape.pull && JSON.stringify(next) === JSON.stringify(earlier)) return;

  pullShapes.setState({
    pulls: [next, ...pulls.filter(({ pull }) => pull !== shape.pull)].slice(0, MOST_PULLS),
  });
};

export const pullKey = (owner: string, repo: string, number: string) =>
  `${owner}/${repo}#${number}`;

/**
 * The conversation as this pull request last showed it, or the latest one's, which is closer than
 * a guess.
 */
export const useRememberedPull = (pull: string): Omit<PullShape, 'pull'> | undefined =>
  useStore(pullShapes, ({ pulls }) => pulls.find((item) => item.pull === pull) ?? pulls[0]);

const heightOf = (element: Element) => sizeOf(element);

const asideOf = (aside: Element) =>
  [...aside.children].flatMap((section) => {
    const height = heightOf(section);
    const title = section.querySelector('h2, h3')?.textContent ?? '';

    return height ? [{ title, height }] : [];
  });

const feedOf = (feed: Element) =>
  [...feed.querySelectorAll(':scope > .feed-card:not(.feed-composer)')].map(heightOf);

/**
 * Keeps `element`'s shape, the column or the feed, as it shows, and again whenever a part of it
 * arrives or changes height.
 */
export const useRememberPull = (
  element: RefObject<HTMLElement | null>,
  pull: string,
  part: 'sections' | 'feed',
) => {
  useEffect(() => {
    const shown = element.current;

    if (!shown) return;

    const keep = () => {
      // Hidden behind another tab, it keeps the shape it last showed.
      if (!heightOf(shown)) return;

      remember(
        part === 'feed' ? { pull, feed: feedOf(shown) } : { pull, sections: asideOf(shown) },
      );
    };

    const resized = new ResizeObserver(keep);

    // Sections and comments can arrive after the rest, so each new one is watched too.
    const watch = () => observeEach(resized, [shown, ...shown.children]);

    const changed = new MutationObserver(watch);

    changed.observe(shown, { childList: true });
    watch();

    return () => {
      changed.disconnect();
      resized.disconnect();
    };
  }, [element, pull, part]);
};

import { persistedStore } from '@visor/ui/state/persisted';
import { useEffect } from 'react';
import type { RefObject } from 'react';
import * as z from 'zod/mini';
import { useStore } from 'zustand';

import { observeEach, sizeOf } from '~/web/shared/element-size';

const AsideSectionSchema = z.object({
  title: z.string(),
  height: z.number(),
});

export type AsideSection = z.infer<typeof AsideSectionSchema>;

const PullShapeSchema = z.object({
  pull: z.string(),
  meta: z.optional(z.number()),
  sections: z.optional(z.array(AsideSectionSchema)),
  feed: z.optional(z.array(z.number())),
});

export type RememberedPull = Omit<z.infer<typeof PullShapeSchema>, 'pull'>;

type PullShape = z.infer<typeof PullShapeSchema>;

const PullShapesSchema = z.object({ pulls: z.array(PullShapeSchema) });

type PullShapes = z.infer<typeof PullShapesSchema>;

const MOST_PULLS = 24;

const pullShapes = persistedStore<PullShapes>({
  key: 'visor:github:pull-shapes',
  defaults: { pulls: [] },
  schema: PullShapesSchema,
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

export const useRememberedPull = (pull: string): RememberedPull | undefined =>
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

export const useRememberPull = (
  element: RefObject<HTMLElement | null>,
  pull: string,
  part: 'meta' | 'sections' | 'feed',
) => {
  useEffect(() => {
    const shown = element.current;

    if (!shown) return;

    const keep = () => {
      const height = heightOf(shown);

      // Hidden behind another tab, it keeps the shape it last showed.
      if (!height) return;

      remember(
        part === 'meta'
          ? { pull, meta: height }
          : part === 'feed'
            ? { pull, feed: feedOf(shown) }
            : { pull, sections: asideOf(shown) },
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

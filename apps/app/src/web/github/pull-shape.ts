import { useEffect } from 'react';
import type { RefObject } from 'react';
import * as z from 'zod/mini';
import { useStore } from 'zustand';

import { observeEach, sizeOf } from '~/web/shared/element-size';
import { recentShapes } from '~/web/shared/remembered-heights';

const AsideSectionSchema = z.object({
  title: z.string(),
  height: z.number(),
});

export type AsideSection = z.infer<typeof AsideSectionSchema>;

const PullShapeSchema = z.object({
  key: z.string(),
  meta: z.optional(z.number()),
  sections: z.optional(z.array(AsideSectionSchema)),
  feed: z.optional(z.array(z.number())),
});

export type RememberedPull = Omit<z.infer<typeof PullShapeSchema>, 'key'>;

const pullShapes = recentShapes('visor:github:pull-shapes', PullShapeSchema);

export const pullKey = (owner: string, repo: string, number: string) =>
  `${owner}/${repo}#${number}`;

export const useRememberedPull = (pull: string): RememberedPull | undefined =>
  useStore(pullShapes.store, ({ shapes }) => shapes.find((item) => item.key === pull) ?? shapes[0]);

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

      pullShapes.remember(
        part === 'meta'
          ? { key: pull, meta: height }
          : part === 'feed'
            ? { key: pull, feed: feedOf(shown) }
            : { key: pull, sections: asideOf(shown) },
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

import type { FileMention } from '@visor/shared/code/file-mentions';
import { mentionedFiles } from '@visor/shared/composer/mention-options';

import type { DraftImage } from '../images/draft-image';

type ByChat<Value> = Record<string, Value>;

export type Drafts = {
  drafts: ByChat<string>;
  stashes: ByChat<string>;
  files: ByChat<readonly FileMention[]>;
  images: ByChat<readonly DraftImage[]>;
  stashedImages: ByChat<readonly DraftImage[]>;
};

export type DraftState = Drafts & {
  draft: (to: string, text: string) => void;
  attach: (to: string, file: FileMention) => void;
  changeImages: (
    to: string,
    change: (images: readonly DraftImage[]) => readonly DraftImage[],
  ) => void;
  clearDraft: (to: string) => void;
  stash: (to: string) => void;
  unstash: (to: string) => void;
  restoreDrafts: (kept: Drafts) => void;
};

type SetDrafts = (change: (state: DraftState) => Partial<DraftState>) => void;

export const NO_IMAGES: readonly DraftImage[] = [];

export const joinDrafts = (...texts: readonly (string | undefined)[]) =>
  texts.filter(Boolean).join('\n\n');

const merged = <Value>(
  first: ByChat<Value>,
  second: ByChat<Value>,
  join: (one: Value, two: Value) => Value,
): ByChat<Value> => {
  const both = Object.entries(second).map(([key, value]) => {
    const before = first[key];

    return [key, before === undefined ? value : join(before, value)] as const;
  });

  return { ...first, ...Object.fromEntries(both) };
};

const joinTexts = (one: string, two: string) => (one === two ? one : joinDrafts(one, two));

const joinLists = <Item>(one: readonly Item[], two: readonly Item[]) => [...one, ...two];

const createStash = (set: SetDrafts): Pick<DraftState, 'stash' | 'unstash'> => ({
  stash: (to) =>
    set(({ drafts, stashes, images, stashedImages }) => ({
      drafts: { ...drafts, [to]: stashes[to] ?? '' },
      stashes: { ...stashes, [to]: drafts[to]?.trim() ? drafts[to] : '' },
      images: { ...images, [to]: stashedImages[to] ?? NO_IMAGES },
      stashedImages: { ...stashedImages, [to]: images[to] ?? NO_IMAGES },
    })),
  unstash: (to) =>
    set(({ drafts, stashes, images, stashedImages }) => ({
      drafts: { ...drafts, [to]: joinDrafts(drafts[to], stashes[to]) },
      stashes: { ...stashes, [to]: '' },
      images: { ...images, [to]: [...(images[to] ?? []), ...(stashedImages[to] ?? [])] },
      stashedImages: { ...stashedImages, [to]: NO_IMAGES },
    })),
});

export const createDrafts = (set: SetDrafts): DraftState => ({
  drafts: {},
  stashes: {},
  files: {},
  images: {},
  stashedImages: {},
  draft: (to, text) => set(({ drafts }) => ({ drafts: { ...drafts, [to]: text } })),
  attach: (to, file) =>
    set(({ drafts, stashes, files }) => {
      const written = joinDrafts(drafts[to], stashes[to]);

      const others = mentionedFiles(written, files[to] ?? []).filter(
        ({ path }) => path !== file.path,
      );

      return { files: { ...files, [to]: [...others, file] } };
    }),
  changeImages: (to, change) =>
    set(({ images }) => ({ images: { ...images, [to]: change(images[to] ?? NO_IMAGES) } })),
  clearDraft: (to) =>
    set(({ drafts, images }) => ({
      drafts: { ...drafts, [to]: '' },
      images: { ...images, [to]: NO_IMAGES },
    })),
  ...createStash(set),
  restoreDrafts: (kept) =>
    set(({ drafts, stashes, files, images, stashedImages }) => ({
      drafts: merged(drafts, kept.drafts, joinTexts),
      stashes: merged(stashes, kept.stashes, joinTexts),
      files: merged(files, kept.files, joinLists),
      images: merged(images, kept.images, joinLists),
      stashedImages: merged(stashedImages, kept.stashedImages, joinLists),
    })),
});

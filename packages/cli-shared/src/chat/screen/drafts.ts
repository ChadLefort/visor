import type { FileMention } from '@visor/shared/code/file-mentions';
import { mentionedFiles } from '@visor/shared/composer/mention-options';

import { isShell } from '../composer/shell-mode';
import type { DraftImage } from '../images/draft-image';

export type ByChat<Value> = Record<string, Value>;

export type Drafts = {
  drafts: ByChat<string>;
  stashes: ByChat<string>;
  files: ByChat<readonly FileMention[]>;
  images: ByChat<readonly DraftImage[]>;
  stashedImages: ByChat<readonly DraftImage[]>;
};

type Unsent = { text: string; content: string; images: readonly DraftImage[]; requestId: string };

export type DraftState = Drafts & {
  unsent: Partial<ByChat<Unsent>>;
  keepUnsent: (to: string, message?: Unsent) => void;
  dropAnswers: (chat: string, open?: string) => void;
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

export const imagesWith = (text: string, images = NO_IMAGES) =>
  isShell(text) ? NO_IMAGES : images;

export const boxFilled = ({ drafts, images }: Pick<Drafts, 'drafts' | 'images'>, to: string) =>
  Boolean(drafts[to] || images[to]?.length);

const answersIn = (chat: string) => `${chat}/answer/`;

export const answerKey = (chat: string, question: string) => answersIn(chat) + question;

export const mergedByChat = <Value>(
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
  unsent: {},
  draft: (to, text) =>
    set(({ drafts, unsent }) => ({
      drafts: { ...drafts, [to]: text },
      unsent: text && text !== unsent[to]?.text ? { ...unsent, [to]: undefined } : unsent,
    })),
  keepUnsent: (to, message) => set(({ unsent }) => ({ unsent: { ...unsent, [to]: message } })),
  dropAnswers: (chat, open) =>
    set(({ drafts }) => ({
      drafts: Object.fromEntries(
        Object.entries(drafts).filter(([key]) => key === open || !key.startsWith(answersIn(chat))),
      ),
    })),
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
    set(({ drafts, images, unsent }) => ({
      drafts: { ...drafts, [to]: '' },
      images: { ...images, [to]: NO_IMAGES },
      unsent: { ...unsent, [to]: undefined },
    })),
  ...createStash(set),
  restoreDrafts: (kept) =>
    set(({ drafts, stashes, files, images, stashedImages }) => ({
      drafts: mergedByChat(drafts, kept.drafts, joinTexts),
      stashes: mergedByChat(stashes, kept.stashes, joinTexts),
      files: mergedByChat(files, kept.files, joinLists),
      images: mergedByChat(images, kept.images, joinLists),
      stashedImages: mergedByChat(stashedImages, kept.stashedImages, joinLists),
    })),
});

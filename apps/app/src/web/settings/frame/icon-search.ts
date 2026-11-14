import { FRAME_ICON_NAMES } from '@visor/shared/frame-icon-names';
import { FRAME_ICONS, type FrameIconName } from '@visor/shared/frame-icons';

/** An icon as the picker lists it: its name, and the words searching finds it by. */
export const iconLabel = (name: FrameIconName) => FRAME_ICONS[name].label;

// Its name, like "bed double", then each of its label's words, like "bedroom" and "bed".
const termsOf = (name: FrameIconName) => [
  name.replaceAll('-', ' '),
  ...iconLabel(name).toLowerCase().split(', '),
];

// 0 when a term starts with the query, 1 when a word inside one does, 2 when one only contains it.
const rank = (name: FrameIconName, query: string) => {
  const terms = termsOf(name);

  if (terms.some((term) => term.startsWith(query))) return 0;

  if (terms.some((term) => term.split(' ').some((word) => word.startsWith(query)))) return 1;

  return terms.some((term) => term.includes(query)) ? 2 : undefined;
};

/**
 * The icons whose name or label has `query` in it: those starting with it first, then those with a
 * word starting with it, then the rest, each in the picker's order. Every icon when it's empty.
 */
export const findIcons = (query: string): FrameIconName[] => {
  const words = query.trim().toLowerCase();

  if (!words) return [...FRAME_ICON_NAMES];

  return FRAME_ICON_NAMES.flatMap((name) => {
    const score = rank(name, words);

    return score === undefined ? [] : [{ name, score }];
  })
    .sort((a, b) => a.score - b.score)
    .map(({ name }) => name);
};

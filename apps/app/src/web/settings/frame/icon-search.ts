import { FRAME_ICON_NAMES } from '@visor/shared/frame/frame-icon-names';
import { FRAME_ICONS } from '@visor/shared/frame/frame-icons';
import type { FrameIconName } from '@visor/shared/frame/frame-icons';

export const iconLabel = (name: FrameIconName) => FRAME_ICONS[name].label;

const termsOf = (name: FrameIconName) => [
  name.replaceAll('-', ' '),
  ...iconLabel(name).toLowerCase().split(', '),
];

const rank = (name: FrameIconName, query: string) => {
  const terms = termsOf(name);

  if (terms.some((term) => term.startsWith(query))) return 0;

  if (terms.some((term) => term.split(' ').some((word) => word.startsWith(query)))) return 1;

  return terms.some((term) => term.includes(query)) ? 2 : undefined;
};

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

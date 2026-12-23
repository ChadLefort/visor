import { sentinelInks } from '@visor/brand/dither/inks';

import { readColors } from './colors';

const read = (element: Element) => {
  const color = readColors(element);
  const text = color('--text');

  return {
    ...sentinelInks({
      page: color('--bg-solid'),
      text,
      dim: color('--dim'),
      accent: color('--accent'),
    }),
    text,
    hot: color('--hot'),
    line: color('--border'),
    warning: color('--warning'),
    yellow: color('--yellow'),
    orange: color('--orange'),
    red: color('--red'),
    purple: color('--purple'),
    green: color('--green'),
    blue: color('--blue'),
  };
};

export type Inks = ReturnType<typeof read>;

const known = new WeakMap<Element, { theme: string | undefined; inks: Inks }>();

export const inksOf = (element: Element) => {
  const theme = document.documentElement.dataset.siteTheme;
  const last = known.get(element);

  if (last && last.theme === theme) return last.inks;

  const inks = read(element);

  known.set(element, { theme, inks });

  return inks;
};

export type Ink = keyof Inks;

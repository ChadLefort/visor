import { readColors } from './colors';
import type { Color } from './colors';

const brightness = ([red, green, blue]: Color) => red + green + blue;

export const inksOf = (element: Element) => {
  const color = readColors(element);
  const page = color('--bg-solid');
  const text = color('--text');
  const dim = color('--dim');
  const [shell, dark] = brightness(text) > brightness(page) ? [text, page] : [page, text];
  const shade: Color = [dark[0] * 0.55, dark[1] * 0.55, dark[2] * 0.55];

  return {
    accent: color('--accent'),
    hot: color('--hot'),
    line: color('--border'),
    warning: color('--warning'),
    yellow: color('--yellow'),
    orange: color('--orange'),
    red: color('--red'),
    purple: color('--purple'),
    green: color('--green'),
    blue: color('--blue'),
    hollow: shell === text ? page : dim,
    text,
    dim,
    shell,
    shade,
  };
};

export type Inks = ReturnType<typeof inksOf>;

export type Ink = keyof Inks;

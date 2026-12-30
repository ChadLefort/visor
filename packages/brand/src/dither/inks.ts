import { channels } from '@visor/shared/appearance/themes';
import type { Palette } from '@visor/shared/appearance/themes';

export type Color = readonly [number, number, number];

const brightness = ([red, green, blue]: Color) => red + green + blue;

export const sentinelInks = ({
  page,
  text,
  dim,
  accent,
}: Record<'page' | 'text' | 'dim' | 'accent', Color>) => {
  const [shell, dark] = brightness(text) > brightness(page) ? [text, page] : [page, text];

  const shade: Color = [
    Math.round(dark[0] * 0.55),
    Math.round(dark[1] * 0.55),
    Math.round(dark[2] * 0.55),
  ];

  return { accent, dim, shell, shade, hollow: shell === text ? page : dim };
};

export const paletteInks = ({ bg, text, dim, accent }: Palette) =>
  sentinelInks({
    page: channels(bg),
    text: channels(text),
    dim: channels(dim),
    accent: channels(accent),
  });

export const EYE_INK_CSS = {
  shell: 'light-dark(var(--bg-solid), var(--text))',
  shade: 'color-mix(in srgb, light-dark(var(--text), var(--bg-solid)) 55%, black)',
  hollow: 'light-dark(var(--dim), var(--bg-solid))',
  accent: 'var(--accent)',
} as const;

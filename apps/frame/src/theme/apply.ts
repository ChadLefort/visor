import type { FrameTheme } from '@visor/shared/frame';

import { derivedTokens } from './derived';

type Theme = Pick<FrameTheme, 'scheme' | 'tokens'>;

const NAME = /^[a-z][a-z0-9-]{0,60}$/;
const HEX = /^#[0-9a-f]{6}$/i;
const RGBA = /^rgba\(\s*\d{1,3},\s*\d{1,3},\s*\d{1,3},\s*(?:0|1|0?\.\d+)\s*\)$/;

/**
 * A theme as one `style` for `:root`: its tokens, then what the frame works out from them. Only
 * custom properties with plain names and six-digit hex or `rgba()` values pass, since the frame's
 * WebView draws nothing else reliably and the values come over the wire.
 */
export const themeStyle = (theme: Theme) => {
  const colors = Object.fromEntries(
    Object.entries(theme.tokens).filter(
      ([name, value]) => NAME.test(name) && (HEX.test(value) || RGBA.test(value)),
    ),
  );

  const entries = Object.entries({ ...colors, ...derivedTokens(colors) });

  return [
    `color-scheme: ${theme.scheme}`,
    ...entries.map(([name, value]) => `--${name}: ${value}`),
  ].join('; ');
};

/**
 * Applies the theme and the owner's scale in one write on `:root`; with no theme, the built-in One
 * Dark defaults show.
 */
export const applyRoot = (theme: Theme | undefined, scale: number, root: HTMLElement) => {
  const parts = [
    theme ? themeStyle(theme) : undefined,
    scale === 1 ? undefined : `--scale: ${scale}`,
  ];

  const style = parts.filter(Boolean).join('; ');

  if (style) root.setAttribute('style', style);
  else root.removeAttribute('style');

  if (theme) root.dataset.scheme = theme.scheme;
  else delete root.dataset.scheme;
};

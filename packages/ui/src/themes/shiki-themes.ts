import type { SyntaxTheme } from '@visor/shared/appearance/themes';

/**
 * Shiki's theme for each syntax theme, loaded when first used. The app's code view and the docs'
 * code blocks both highlight with these, so code looks the same in each.
 */
export const SHIKI_THEMES = {
  'dark-plus': () => import('shiki/themes/dark-plus.mjs'),
  'one-dark-pro': () => import('shiki/themes/one-dark-pro.mjs'),
  dracula: () => import('shiki/themes/dracula.mjs'),
  'catppuccin-mocha': () => import('shiki/themes/catppuccin-mocha.mjs'),
  'tokyo-night': () => import('shiki/themes/tokyo-night.mjs'),
  'gruvbox-dark-medium': () => import('shiki/themes/gruvbox-dark-medium.mjs'),
  nord: () => import('shiki/themes/nord.mjs'),
  'rose-pine': () => import('shiki/themes/rose-pine.mjs'),
  'github-dark': () => import('shiki/themes/github-dark.mjs'),
  'catppuccin-latte': () => import('shiki/themes/catppuccin-latte.mjs'),
  'github-light': () => import('shiki/themes/github-light.mjs'),
  'solarized-light': () => import('shiki/themes/solarized-light.mjs'),
  'one-light': () => import('shiki/themes/one-light.mjs'),
} satisfies Record<SyntaxTheme, () => Promise<unknown>>;

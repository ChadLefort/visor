/**
 * Visor's name as the banner, the cover and the thumbnails set it: capitals in a light JetBrains
 * Mono, tracked wide.
 */
export const WORDMARK = {
  text: 'VISOR',
  font: 'JetBrains Mono',
  weight: 150,
  tracking: '0.14em',
} as const;

/** The wordmark in a terminal, where a space between letters stands in for the tracking. */
export const TERMINAL_WORDMARK = WORDMARK.text.split('').join(' ');

/** The tagline under the wordmark, typed out with a block cursor. */
export const TAGLINE = 'your local development agent';

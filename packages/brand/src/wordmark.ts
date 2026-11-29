export const WORDMARK = {
  text: 'VISOR',
  font: 'JetBrains Mono',
  weight: 150,
  tracking: '0.14em',
} as const;

export const TERMINAL_WORDMARK = WORDMARK.text.split('').join(' ');

export const TAGLINE = 'your local development agent';

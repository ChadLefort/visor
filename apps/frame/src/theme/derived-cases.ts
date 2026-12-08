export const DERIVED_CASES: readonly {
  name: string;
  colors: Readonly<Record<string, string>>;
  shows: Readonly<Record<string, string>>;
}[] = [
  {
    name: 'One Dark',
    colors: {
      'bg-solid': '#1b1f24',
      accent: '#4ec9b0',
      dim: '#9199a8',
      blue: '#569cd6',
      orange: '#ffb86c',
    },
    shows: {
      night: '#000000',
      'over-photo': 'rgba(27, 31, 36, 0.74)',
      scrim: 'rgba(10, 12, 14, 0.72)',
      'accent-dim': '#276458',
      'accent-glow': 'rgba(78, 201, 176, 0.28)',
      'night-accent': '#4ec9b0',
      'night-text': '#9199a8',
      'series-first': '#4186be',
      'series-second': '#b9792d',
    },
  },
  {
    name: 'GitHub Light',
    colors: {
      'bg-solid': '#eaeef2',
      accent: '#0964cf',
      dim: '#59636e',
      blue: '#0969da',
      orange: '#bc4c00',
    },
    shows: {
      night: '#000000',
      'over-photo': 'rgba(234, 238, 242, 0.74)',
      scrim: 'rgba(23, 23, 24, 0.72)',
      'accent-dim': '#043267',
      'accent-glow': 'rgba(9, 100, 207, 0.28)',
      'night-accent': '#2274d4',
      'night-text': '#727a84',
      'series-first': '#3270c7',
      'series-second': '#bc5a29',
    },
  },
  {
    name: 'Dracula',
    colors: { 'bg-solid': '#191a21', accent: '#bd93f9', dim: '#9aa0c4' },
    shows: {
      night: '#000000',
      'over-photo': 'rgba(25, 26, 33, 0.74)',
      scrim: 'rgba(10, 10, 13, 0.72)',
      'accent-dim': '#5e497c',
      'accent-glow': 'rgba(189, 147, 249, 0.28)',
      'night-accent': '#bd93f9',
      'night-text': '#9aa0c4',
    },
  },
];

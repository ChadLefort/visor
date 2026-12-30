export const LOADING_RING = {
  rim: '#6e757c',
  arc: 0.25,
  lineShare: 1 / 9,
  minLine: 1.5,
  trackOpacity: 0.2,
  lensFrom: 12,
  lensShare: 0.54,
  rimShare: 1 / 32,
  minRim: 0.75,
  pupilShare: 0.2,
  pupilReach: 0.25,
  turnMs: 900,
  orbitMs: 3000,
  beatMs: 2000,
  pulseMs: 1000,
  pulseOpacity: 0.4,
} as const;

export const PULL_REFRESH = {
  size: 28,
  appear: 44,
  trigger: 110,
  reach: 240,
  stillTop: 8,
} as const;

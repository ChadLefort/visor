import { providerTone } from '@visor/ui/marks/provider-marks';

const TONES = [
  'var(--orange)',
  'var(--green)',
  'var(--purple)',
  'var(--blue)',
  'var(--teal)',
  'var(--yellow)',
  'var(--cyan)',
  'var(--red)',
] as const;

export const toneAt = (index: number) => TONES[index % TONES.length] ?? TONES[0];

export const spendTone = (provider: string, index: number) =>
  providerTone(provider) ?? toneAt(index);

export const outsideTone = (provider: string, index: number) =>
  `color-mix(in srgb, ${spendTone(provider, index)} 45%, transparent)`;

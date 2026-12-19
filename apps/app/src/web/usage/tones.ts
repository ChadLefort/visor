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

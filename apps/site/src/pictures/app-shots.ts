import type { ImageMetadata } from 'astro';

const FILES = import.meta.glob<ImageMetadata>('../media/app/*.webp', {
  eager: true,
  import: 'default',
});

export type Screen = 'chat' | 'split' | 'pick' | 'code' | 'needs' | 'question' | 'answer' | 'diff';

export const appShot = (screen: Screen, theme: string) => {
  const file = FILES[`../media/app/${screen}-${theme}.webp`];

  if (!file) throw new Error(`There is no picture of ${screen} in ${theme}`);

  return file;
};

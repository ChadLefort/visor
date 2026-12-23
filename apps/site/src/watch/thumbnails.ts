import type { ImageMetadata } from 'astro';

const FILES = import.meta.glob<ImageMetadata>('../media/thumbs/*.webp', {
  eager: true,
  import: 'default',
});

export const thumbnail = (video: 'tour' | 'intro', theme: string) => {
  const file = FILES[`../media/thumbs/${video}-${theme}.webp`];

  if (!file) throw new Error(`There is no ${video} thumbnail in ${theme}`);

  return file;
};

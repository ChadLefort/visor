import { sentinelInks } from '@visor/brand/dither/inks';
import type { Color } from '@visor/brand/dither/inks';

const channel = (hex: string, at: number) => Number.parseInt(hex.slice(at, at + 2), 16);

export const readColors = (element: Element) => {
  const style = getComputedStyle(element);

  return (name: string): Color => {
    const hex = style.getPropertyValue(name).trim().slice(1);

    return [channel(hex, 0), channel(hex, 2), channel(hex, 4)];
  };
};

export const readSentinelInks = (element: Element) => {
  const color = readColors(element);

  return sentinelInks({
    page: color('--bg-solid'),
    text: color('--text'),
    dim: color('--dim'),
    accent: color('--accent'),
  });
};

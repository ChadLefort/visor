import type { NativeImage } from '@opentui/core';

export const colorsOf = (image: NativeImage) => {
  const { data } = image.raw('rgba8');
  const colors = new Map<string, number>();

  for (let at = 0; at < data.length; at += 4) {
    const color = data.subarray(at, at + 4).join();

    colors.set(color, (colors.get(color) ?? 0) + 1);
  }

  return colors;
};

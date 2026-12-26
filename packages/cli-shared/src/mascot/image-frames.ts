import type { NativeImage } from '@opentui/core';
import type { CliColors } from '@visor/cli-shared/theme/colors';

type Drawn<Draw> = { hex: CliColors; draw: Draw; frames: Map<string, NativeImage> };

export const imageFrames = <Draw>(artist: (hex: CliColors) => Draw) => {
  let drawn: Drawn<Draw> | undefined;

  const drawnIn = (hex: CliColors) => {
    if (drawn?.hex === hex) return drawn;

    for (const image of drawn?.frames.values() ?? []) image.dispose();

    drawn = { hex, draw: artist(hex), frames: new Map() };

    return drawn;
  };

  return (hex: CliColors, key: string, frame: (draw: Draw) => NativeImage) => {
    const { draw, frames } = drawnIn(hex);
    const image = frames.get(key) ?? frame(draw);

    frames.set(key, image);

    return image;
  };
};

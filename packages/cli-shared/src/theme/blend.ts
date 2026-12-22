import { RGBA } from '@opentui/core';

export const mix = (under: string, over: string, share: number) => {
  const [a, b] = [RGBA.fromHex(under), RGBA.fromHex(over)];
  const blend = (from: number, to: number) => from + (to - from) * share;

  return RGBA.fromValues(blend(a.r, b.r), blend(a.g, b.g), blend(a.b, b.b), 1);
};

import { RGBA } from '@opentui/core';

type Color = string | RGBA;

const rgba = (color: Color) => (typeof color === 'string' ? RGBA.fromHex(color) : color);

export const mix = (under: Color, over: Color, share: number) => {
  const [a, b] = [rgba(under), rgba(over)];
  const blend = (from: number, to: number) => from + (to - from) * share;

  return RGBA.fromValues(blend(a.r, b.r), blend(a.g, b.g), blend(a.b, b.b), 1);
};

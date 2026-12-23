interface Lamp {
  left: number;
  top: number;
  wide: number;
  tall: number;
}

const LAMPS = {
  glow: [{ left: 0.5, top: 0.6, wide: 0.72, tall: 0.75 }],
  dusk: [{ left: 0.5, top: 1, wide: 0.85, tall: 0.75 }],
  halo: [{ left: 0.5, top: 0.62, wide: 0.66, tall: 0.75 }],
  lamps: [
    { left: 0, top: 0.85, wide: 0.42, tall: 0.75 },
    { left: 1, top: 0.35, wide: 0.42, tall: 0.75 },
  ],
  dawn: [{ left: 0.9, top: 0.95, wide: 0.85, tall: 0.75 }],
  stretch: [
    { left: 0.5, top: 0.2, wide: 0.8, tall: 0.32 },
    { left: 0.05, top: 0.55, wide: 0.7, tall: 0.32 },
    { left: 0.95, top: 0.86, wide: 0.7, tall: 0.32 },
  ],
} satisfies Record<string, Lamp[]>;

export type FieldName = keyof typeof LAMPS;

export const shadeAt = (field: FieldName, across: number, down: number) => {
  let near = 0;

  for (const { left, top, wide, tall } of LAMPS[field]) {
    near = Math.max(near, 1 - Math.hypot((across - left) / wide, (down - top) / tall));
  }

  return { light: 0.006 + near ** 1.5 * 0.05, strength: 0.14 + near * 0.26 };
};

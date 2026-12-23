interface Lamp {
  left: number;
  top: number;
  reach: number;
}

const LAMPS = {
  glow: [{ left: 0.5, top: 0.6, reach: 0.72 }],
  dusk: [{ left: 0.5, top: 1, reach: 0.85 }],
  halo: [{ left: 0.5, top: 0.62, reach: 0.66 }],
  lamps: [
    { left: 0, top: 0.85, reach: 0.42 },
    { left: 1, top: 0.35, reach: 0.42 },
  ],
  dawn: [{ left: 0.9, top: 0.95, reach: 0.85 }],
} satisfies Record<string, Lamp[]>;

export type FieldName = keyof typeof LAMPS;

export const shadeAt = (field: FieldName, across: number, down: number) => {
  const near = Math.max(
    ...LAMPS[field].map(({ left, top, reach }) =>
      Math.max(0, 1 - Math.hypot((across - left) / reach, (down - top) / 0.75)),
    ),
  );

  return { light: 0.012 + near ** 1.5 * 0.1, strength: 0.2 + near * 0.36 };
};

const nearest = (value: number, steps: readonly number[]) =>
  steps.reduce<number | undefined>(
    (best, step) =>
      best === undefined || Math.abs(step - value) < Math.abs(best - value) ? step : best,
    undefined,
  );

/**
 * The level a tap at `at` px along a `length` px track sets: exactly a step whose mark is within
 * `reach` px, else the level under the finger.
 */
export const tapLevel = (at: number, length: number, steps: readonly number[], reach = 24) => {
  const level = Math.max(0, Math.min(100, Math.round((at / length) * 100)));
  const step = nearest(level, steps);

  return step !== undefined && Math.abs((step / 100) * length - at) <= reach ? step : level;
};

/** The level a drag sets: a step when it passes within `snap` of one, else where it is. */
export const dragLevel = (level: number, steps: readonly number[], snap = 3) => {
  const step = nearest(level, steps);

  return step !== undefined && Math.abs(step - level) <= snap ? step : level;
};

/** The step the light is at, within 2, for its button to show as on. */
export const activeStep = (level: number, steps: readonly number[]) =>
  steps.find((step) => Math.abs(step - level) <= 2);

import { expect, test } from 'bun:test';

import { FRAME_SENSOR_SCALE_CASES, sensorScale } from './frame-sensor-graph';

test("spans a sensor's graph on round numbers past its readings, a grid line each step", () => {
  for (const { name, values, shows } of FRAME_SENSOR_SCALE_CASES) {
    const { low, high, ticks } = sensorScale(values);

    expect({ name, ticks }).toEqual({ name, ticks: [...shows.ticks] });
    expect(low).toBeCloseTo(shows.low, 9);
    expect(high).toBeCloseTo(shows.high, 9);
  }
});

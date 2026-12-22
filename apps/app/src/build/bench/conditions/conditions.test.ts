import { expect, it } from 'bun:test';

import { unfit } from './conditions';
import { worstState } from './machine-state';
import { parseMachineState } from './parse-machine-state';

const state = (over: Partial<ReturnType<typeof quiet>> = {}) => ({ ...quiet(), ...over });

const quiet = () =>
  parseMachineState(
    'System-wide power settings:\n SleepDisabled\t\t1\nCurrently in use:\n lowpowermode         0\n',
    'com.apple.system.thermalpressurelevel 0\n',
    '41\ntotal = 7168.00M  used = 5977.31M  free = 1190.69M  (encrypted)\n',
    2,
  );

it("reads a Mac's power, heat, memory and swap", () => {
  expect(quiet()).toEqual({
    peakLoad: 2,
    lowPower: false,
    thermalPressure: 0,
    freeMemoryPercent: 41,
    swapBytes: 5977.31 * 1024 ** 2,
  });

  for (const [name, on] of [
    [' lowpowermode         1', true],
    [' powermode            1', true],
    [' powermode            2', false],
    [' standby              1', false],
  ] as const) {
    expect(
      parseMachineState(name, 'com.apple.system.thermalpressurelevel 2', '9\nused = 1.00M', 1),
    ).toMatchObject({ lowPower: on, thermalPressure: 2 });
  }

  expect(() => parseMachineState('', 'no such key', '41\nused = 1.00M', 1)).toThrow("Can't read");
});

it('names every reason a machine is unfit, and none on a quiet one', () => {
  expect(unfit({ load: 3, cores: 10, state: state() })).toEqual([]);
  expect(
    unfit({ load: 10.7, cores: 10, state: state({ lowPower: true, thermalPressure: 1 }) }),
  ).toEqual([
    'the load is 10.7, above 3.5 on 10 cores',
    'low power mode is on',
    'the machine is throttling for heat (thermal pressure 1)',
  ]);
});

it('keeps the worst of each reading', () => {
  expect(
    worstState(
      state({ peakLoad: 9, freeMemoryPercent: 60 }),
      state({ thermalPressure: 1, swapBytes: 1 }),
    ),
  ).toEqual({
    peakLoad: 9,
    lowPower: false,
    thermalPressure: 1,
    freeMemoryPercent: 41,
    swapBytes: 5977.31 * 1024 ** 2,
  });
  expect(worstState(undefined, state())).toEqual(state());
});

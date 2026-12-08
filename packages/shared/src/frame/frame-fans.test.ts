import { expect, test } from 'bun:test';

import { fanSpeeds, FRAME_FAN_SPEED_CASES } from './frame-fans';

test.each(FRAME_FAN_SPEED_CASES.map((each) => [each.name, each] as const))(
  'gives %s its speed buttons',
  (_, { speeds, shows }) => {
    expect(fanSpeeds({ speeds })).toEqual([...shows]);
  },
);

import { expect, it } from 'bun:test';

import { DIAL_TEXT_CASES, dialText } from './frame-dial-text';

const hundredths = (value: number) => Math.round(value * 100) / 100;

it('sizes the dial text with the dial, inside the bounds the scale sets', () => {
  for (const { diameter, scale, shows } of DIAL_TEXT_CASES) {
    const text = dialText(diameter, scale);

    expect({
      diameter,
      action: hundredths(text.action),
      target: hundredths(text.target),
      now: hundredths(text.now),
    }).toEqual({ diameter, ...shows });
  }
});

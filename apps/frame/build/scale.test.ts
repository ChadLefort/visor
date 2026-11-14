import { expect, it } from 'bun:test';

import { scaleCss } from './scale';

it('scales lengths with the owner, keeping hairlines, rem and container queries as written', () => {
  expect(scaleCss('.a{padding:8px 1px;width:2rem}')).toBe(
    '.a{padding:calc(8px * var(--scale)) 1px;width:2rem}',
  );
  expect(scaleCss('@container (max-width: 380px){.a{gap:12px}}')).toBe(
    '@container (max-width: 380px){.a{gap:calc(12px * var(--scale))}}',
  );
});

it('keeps text at 16 px or more, a size that follows the card too', () => {
  expect(scaleCss('.a{font-size:20px}')).toBe('.a{font-size:max(16px, calc(20px * var(--scale)))}');
  expect(scaleCss('.a{font-size:clamp(18px, 7cqmin, 28px)}')).toBe(
    '.a{font-size:max(16px, clamp(calc(18px * var(--scale)), 7cqmin, calc(28px * var(--scale))))}',
  );
  expect(scaleCss('.a{font-size:clamp(14px, 0.075em, 22px)}')).toBe(
    '.a{font-size:max(14px, clamp(calc(14px * var(--scale)), 0.075em, calc(22px * var(--scale))))}',
  );
});

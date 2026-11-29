import { expect, it } from 'bun:test';

import { cliDoctorRules as doctorRules } from './doctor-rules';

it('enables React 19 guidance without DOM, SSR, Ink, or TanStack capabilities', () => {
  for (const rule of [
    'react-doctor/prefer-use-effect-event',
    'react-doctor/no-ref-current-in-render',
    'react-doctor/no-giant-component',
  ]) {
    expect(['warn', 'error']).toContain(doctorRules[rule]);
  }

  expect(doctorRules['react-doctor/no-unknown-property']).toBeUndefined();
  expect(doctorRules['react-doctor/only-export-components']).toBeUndefined();
  expect(
    Object.keys(doctorRules).filter((key) =>
      /^react-doctor\/(ink-|server-|client-|query-)/.test(key),
    ),
  ).toEqual([]);
});

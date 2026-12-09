import { expect, it } from 'bun:test';

import { nativeDefines } from './native-libc';

it('only fixes the libc selection for Linux host builds', () => {
  expect(nativeDefines('linux', { header: { glibcVersionRuntime: '2.39' } })).toEqual({
    'process.env.OPENTUI_LIBC': '"glibc"',
  });
  expect(nativeDefines('linux', { header: {} })).toEqual({
    'process.env.OPENTUI_LIBC': '"musl"',
  });
  expect(nativeDefines('darwin', undefined)).toEqual({});
  expect(nativeDefines('win32', undefined)).toEqual({});
  expect(() => nativeDefines('linux', undefined)).toThrow('Cannot determine');
});

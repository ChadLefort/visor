import { expect, test } from 'bun:test';

import { fileContext } from '@visor/shared/code/file-context';

import { userText } from './user-text';

test('leaves the contents of a mentioned file out of the message', () => {
  const context = fileContext([{ path: 'src/login.ts', content: 'export const login = 1;' }]);

  expect(userText(`read @src/login.ts\n\n${context}`)).toEqual({
    text: 'read @src/login.ts',
    notes: [],
  });
});

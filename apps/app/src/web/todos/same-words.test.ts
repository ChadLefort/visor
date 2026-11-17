import { expect, it } from 'bun:test';

import { sameWords } from '@visor/shared/todo-start';

import { sameWords as serverSameWords } from '@/server/todos/documents';

// The screens say "Sent as written" by the words the server compares, so both read text alike.
const TEXTS = ['', ' ', 'Plan it', 'Plan  it', ' Plan it\n', 'Plan\tit', 'Plan\r\nit', 'plan it'];

it("reads every pair of texts as the server's sameWords does", () => {
  for (const title of TEXTS)
    for (const notes of TEXTS)
      for (const other of TEXTS) {
        const a = { title, notes };
        const b = { title: other, notes: title };

        expect(sameWords(a, b)).toBe(serverSameWords(a, b));
      }
});

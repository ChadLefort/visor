import { expect, test } from 'bun:test';

import { writeKeySteps } from './key-steps';

const typed = async (...steps: Parameters<typeof writeKeySteps>[1]) => {
  const writes: string[] = [];
  const pauses: number[] = [];

  await writeKeySteps(
    (data) => writes.push(data),
    steps,
    async (ms) => pauses.push(ms),
  );

  return { writes, pauses };
};

test('writes each step on its own, waiting longer after a paste than after a key', async () => {
  expect(
    await typed(
      { kind: 'paste', text: '/tmp/photo.png' },
      { kind: 'paste', text: 'what is this?' },
      { kind: 'key', key: 'enter' },
      { kind: 'key', key: 'down' },
    ),
  ).toEqual({
    writes: [
      '\u001b[200~/tmp/photo.png\u001b[201~',
      '\u001b[200~what is this?\u001b[201~',
      '\r',
      '\u001b[B',
    ],
    pauses: [150, 150, 60],
  });
});

test('encodes the named keys', async () => {
  const { writes } = await typed(
    { kind: 'key', key: 'escape' },
    { kind: 'key', key: 'ctrl-c' },
    { kind: 'key', key: 'space' },
  );

  expect(writes).toEqual(['\u001b', '\u0003', ' ']);
});

test('keeps pasted text from closing the paste or sending keys of its own', async () => {
  const { writes } = await typed({
    kind: 'paste',
    text: 'one\r\ntwo\u001b[201~\u0003rm -rf ~\u009b\tend',
  });

  expect(writes).toEqual(['\u001b[200~one\ntwo[201~rm -rf ~\tend\u001b[201~']);
});

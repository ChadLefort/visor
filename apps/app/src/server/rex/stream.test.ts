import { expect, test } from 'bun:test';

import { rexStreamParser } from './stream';
import type { RexPart } from './stream';

const NONCE = 11_241_854_674_655_972_643n;
const bytes = (text: string) => new TextEncoder().encode(text);

const message = (json: object, nonce = NONCE) =>
  `\u001b_rex1;${nonce};${JSON.stringify(json)}\u001b\\`;

const text = (part: RexPart | undefined) =>
  part && 'bytes' in part ? new TextDecoder().decode(part.bytes) : undefined;

test('the snapshot is everything before the first message, and output follows', () => {
  const parse = rexStreamParser(NONCE);

  const parts = parse(
    bytes(`GHOSTSNP-snapshot${message({ type: 'resize', cols: 60, rows: 20 })}ls\r\n`),
  );

  expect(parts.map((part) => part.type)).toEqual(['snapshot', 'resize', 'data']);
  expect(text(parts[0])).toBe('GHOSTSNP-snapshot');
  expect(parts[1]).toEqual({ type: 'resize', cols: 60, rows: 20 });
  expect(text(parts[2])).toBe('ls\r\n');
});

test('a message split across chunks is read once it arrives whole', () => {
  const parse = rexStreamParser(NONCE);
  const whole = bytes(`snap${message({ type: 'resize', cols: 80, rows: 24 })}after`);

  const parts = [
    ...parse(whole.subarray(0, 7)),
    ...parse(whole.subarray(7, 30)),
    ...parse(whole.subarray(30)),
  ];

  expect(parts.map((part) => part.type)).toEqual(['snapshot', 'resize', 'data']);
  expect(text(parts[0])).toBe('snap');
  expect(text(parts[2])).toBe('after');
});

test("a look-alike a program printed, with another nonce, stays in the program's output", () => {
  const parse = rexStreamParser(NONCE);

  parse(bytes(message({ type: 'resize', cols: 1, rows: 1 })));

  const forged = message({ type: 'child_exited', exit_code: 0 }, 42n);
  const parts = parse(bytes(`echo ${forged}`));

  expect(parts).toHaveLength(1);
  expect(text(parts[0])).toBe(`echo ${forged}`);
});

test("a message this version doesn't know still ends the snapshot, and an exit is read", () => {
  const parse = rexStreamParser(NONCE);

  const parts = parse(
    bytes(
      `snap${message({ type: 'theme', background: '#000000' })}${message({ type: 'child_exited', exit_code: 3 })}`,
    ),
  );

  expect(parts).toEqual([
    { type: 'snapshot', bytes: expect.any(Uint8Array) },
    { type: 'exit', code: 3 },
  ]);
});

test('a stream that never sends a message hands its snapshot on instead of holding it all', () => {
  const parse = rexStreamParser(NONCE);
  const chunk = new Uint8Array(16 * 1024 * 1024).fill(0x61);
  const parts: RexPart[] = [];

  for (let read = 0; read < 8 && !parts.length; read++) parts.push(...parse(chunk));

  expect(parts[0]?.type).toBe('snapshot');
  expect(parse(bytes('more')).map((part) => part.type)).toEqual(['data']);
});

test("a message that never ends flows on as the program's bytes", () => {
  const parse = rexStreamParser(NONCE);

  parse(bytes(message({ type: 'resize', cols: 1, rows: 1 })));

  const opened = `\u001b_rex1;${NONCE};{"type":"resize"`;
  const parts = parse(bytes(opened + 'x'.repeat(128 * 1024)));

  expect(parts.map((part) => part.type)).toEqual(['data']);
  expect(text(parts[0])).toStartWith(opened);
});

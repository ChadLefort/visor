import { expect, test } from 'bun:test';

import { avccChunk, avcCodec, createFramer, scanAccessUnit, semuPacket } from './video-records';

test('splits a byte stream into records however the chunks fall', () => {
  const frame = createFramer();

  expect(frame(new Uint8Array([0, 0, 0, 2, 9]))).toEqual([]);
  expect(frame(new Uint8Array([8, 0, 0, 0, 1, 7, 0, 0]))).toEqual([
    new Uint8Array([9, 8]),
    new Uint8Array([7]),
  ]);
  expect(frame(new Uint8Array([0, 0]))).toEqual([new Uint8Array([])]);
});

test('reads serve-sim tags and the codec from an avcC record', () => {
  expect(avccChunk(new Uint8Array([2, 1, 2]))).toEqual({
    type: 'keyframe',
    payload: new Uint8Array([1, 2]),
  });
  expect(avccChunk(new Uint8Array([9]))).toBeUndefined();
  expect(avcCodec(new Uint8Array([1, 0x64, 0x00, 0x1f]))).toBe('avc1.64001f');
});

test('finds keyframes and the SPS in an emulator packet, past its header', () => {
  const header = new Uint8Array(16);
  const view = new DataView(header.buffer);

  view.setUint32(0, 0x53_45_4d_55);
  view.setUint8(4, 1);
  view.setUint8(5, 1);

  const body = new Uint8Array([0, 0, 0, 1, 0x67, 0x42, 0, 0x1f, 0, 0, 1, 0x65, 0x88]);
  const packet = new Uint8Array([...header, ...body]);

  expect(semuPacket(packet)).toEqual({ data: body, key: true });
  expect(semuPacket(body)).toEqual({ data: body, key: undefined });

  const scanned = scanAccessUnit(body);

  expect(scanned.key).toBe(true);
  expect(avcCodec(scanned.sps ?? new Uint8Array())).toBe('avc1.42001f');
});

import { afterAll, expect, it } from 'bun:test';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';
import { deflateSync, inflateSync } from 'node:zlib';

import { mascotIconPng } from '../src/image.node';
import { sameContents } from './contents';
import { ROOT } from './renders';

const directory = mkdtempSync(join(tmpdir(), 'brand-contents-'));

afterAll(() => rmSync(directory, { recursive: true, force: true }));

const sameBytes = (actual: Buffer, saved: Buffer) => {
  const path = join(directory, 'saved');

  writeFileSync(path, saved);

  return sameContents(relative(ROOT, path), actual);
};

const original = Buffer.from(mascotIconPng(48));
const idatAt = original.indexOf('IDAT');
const pixels = inflateSync(original.subarray(idatAt + 4, original.indexOf('IEND') - 8));

const withImageData = (rows: Buffer, level: number) => {
  const data = deflateSync(rows, { level });
  const chunk = Buffer.alloc(data.length + 12);

  chunk.writeUInt32BE(data.length, 0);
  chunk.write('IDAT', 4, 'ascii');
  data.copy(chunk, 8);
  chunk.writeUInt32BE(Bun.hash.crc32(chunk.subarray(4, data.length + 8)), data.length + 8);

  return Buffer.concat([
    original.subarray(0, idatAt - 4),
    chunk,
    original.subarray(original.indexOf('IEND') - 4),
  ]);
};

it('treats the same pixels compressed differently as the same PNG', () => {
  const recompressed = withImageData(pixels, 1);

  expect(recompressed.equals(original)).toBe(false);
  expect(sameBytes(recompressed, original)).toBe(true);
});

it('tells PNGs apart by a single pixel or their size', () => {
  const changed = Buffer.from(pixels);

  changed[1] = (changed[1] ?? 0) ^ 1;

  expect(sameBytes(withImageData(changed, 9), original)).toBe(false);
  expect(sameBytes(Buffer.from(mascotIconPng(72)), original)).toBe(false);
});

it('compares other files byte for byte, and a missing file as different', () => {
  expect(sameBytes(Buffer.from('<svg/>'), Buffer.from('<svg/>'))).toBe(true);
  expect(sameBytes(Buffer.from('<svg/>'), Buffer.from('<svg />'))).toBe(false);
  expect(sameContents(relative(ROOT, join(directory, 'missing')), '<svg/>')).toBe(false);
});

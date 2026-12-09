import { describe, expect, test } from 'bun:test';
import { join } from 'node:path';

import { ApkError, apkFile, readApk } from './apk';
import type { ApkSource } from './apk';

/*
 * The fixtures are real APKs, each a manifest and nothing else, written by Android's own tools
 * (build-tools 34) and signed with a throwaway EC key, v1 and v2:
 *
 *   aapt2 link -o u.apk --manifest AndroidManifest.xml -I platforms/android-23/android.jar
 *   zipalign -f 4 u.apk z.apk
 *   apksigner sign --ks fixture.jks --min-sdk-version 23 --v1-signing-enabled true \
 *     --v2-signing-enabled true --v3-signing-enabled false --out frame.apk z.apk
 *
 * `frame.apk` is com.visor.frame 7 ("0.0.7"); `other.apk` is com.example.lantern, the same key.
 * `apksigner verify --print-certs` gives the certificate's SHA-256 below.
 */
const FIXTURES = join(import.meta.dir, 'apk-fixtures');
const SIGNER = '430f70e2730376c12640cc5db50c0e199fde7f728f9a35214f17b0a8d722050b';

const apkBytes = (bytes: Uint8Array): ApkSource => ({
  size: bytes.byteLength,
  read: async (offset, length) => {
    if (offset < 0 || offset + length > bytes.byteLength) {
      throw new ApkError('The APK is cut short.');
    }

    return bytes.subarray(offset, offset + length);
  },
});

const bytesOf = async (name: string) =>
  new Uint8Array(await Bun.file(join(FIXTURES, name)).arrayBuffer());

const refusal = async (bytes: Uint8Array) => {
  const error = await readApk(apkBytes(bytes)).catch((error: unknown) => error);

  expect(error).toBeInstanceOf(ApkError);

  return (error as ApkError).message;
};

describe('reading an APK', () => {
  test('reads the package, version and signing certificate Android’s tools wrote', async () => {
    expect(await readApk(apkFile(join(FIXTURES, 'frame.apk')))).toEqual({
      package: 'com.visor.frame',
      versionCode: 7,
      versionName: '0.0.7',
      signer: SIGNER,
    });

    expect(await readApk(apkBytes(await bytesOf('other.apk')))).toMatchObject({
      package: 'com.example.lantern',
      signer: SIGNER,
    });
  });

  test('refuses what isn’t an APK', async () => {
    expect(
      await refusal(
        new TextEncoder().encode(JSON.stringify({ name: 'not an apk, only some JSON' })),
      ),
    ).toContain('isn’t a ZIP');
    expect(await refusal(new Uint8Array(4096))).toContain('isn’t a ZIP');
    expect(await refusal(new Uint8Array(3))).toContain('too small');
  });

  test('refuses an APK cut short anywhere', async () => {
    const whole = await bytesOf('frame.apk');

    for (const length of [whole.length - 1, whole.length - 100, 4096, 200]) {
      expect(await refusal(whole.subarray(0, length))).toBeString();
    }
  });

  test('refuses an APK with no v2 signature, without reading past its block', async () => {
    const bytes = await bytesOf('frame.apk');
    const magic = new TextEncoder().encode('APK Sig Block 42');
    const at = Buffer.from(bytes).indexOf(Buffer.from(magic));

    expect(at).toBeGreaterThan(0);
    bytes[at] = 0x61;
    expect(await refusal(bytes)).toContain('APK Signature Scheme v2');
  });

  test('refuses an APK whose manifest is damaged', async () => {
    const bytes = await bytesOf('frame.apk');
    const name = Buffer.from('AndroidManifest.xml');
    const central = Buffer.from(bytes).lastIndexOf(name);

    bytes[central] = 0x61;
    expect(await refusal(bytes)).toContain('no AndroidManifest.xml');
  });

  test('stops at random damage rather than reading out of bounds', async () => {
    const whole = await bytesOf('frame.apk');
    let seed = 7;

    for (let round = 0; round < 200; round++) {
      const bytes = whole.slice();

      for (let i = 0; i < 8; i++) {
        seed = (seed * 1_103_515_245 + 12_345) % 2 ** 31;
        bytes[seed % bytes.length] = seed & 0xff;
      }

      // Either it still reads (the damage missed what it reads) or it says why it can't.
      const result = await readApk(apkBytes(bytes)).catch((error: unknown) => error);

      if (result instanceof Error) expect(result).toBeInstanceOf(ApkError);
    }
  });
});

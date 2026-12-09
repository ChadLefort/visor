import { expect, test } from 'bun:test';

import { runAndroidApiPathLint } from './android-api-paths';
import { inCheckout, lintResult } from './checkout.fixture';

const FILE = 'apps/frame/android/src/main/kotlin/com/visor/frame/net/VisorApi.kt';

const lintKotlin = (file: string, text: string) =>
  inCheckout({ [file]: text }, (cwd) => lintResult(() => runAndroidApiPathLint(cwd)));

test('flags a string that starts with an API path, on its line', async () => {
  const text = [
    'fun todos() =',
    '  get("/api/frame/todos")',
    'val raw = """/api/frame/stream"""',
  ].join('\n');

  const { code, output } = await lintKotlin(FILE, text);

  expect(code).toBe(1);
  expect(output).toContain(`  ${FILE}:2  "/api/frame/todos"`);
  expect(output).toContain(`  ${FILE}:3  "/api/frame/stream"`);
  expect(output).toContain('Build the path with FramePaths');
});

test('leaves comments, char literals and paths built elsewhere alone', async () => {
  const text = [
    '/** `GET "/api/frame/photo-source"`. */',
    '// See "/api/frame/pair".',
    "val quote = '\"'",
    'post(FramePaths.pair(), body)',
    'val url = "$origin${FrameWire.API_PATH}/"',
    'val site = "https://example.com/api/frame"',
  ].join('\n');

  expect(await lintKotlin(FILE, text)).toEqual({ code: 0, output: '' });
});

test('reads only the Android main sources', async () => {
  const text = 'fun todos() = get("/api/frame/todos")';

  expect(
    await lintKotlin('apps/frame/android/src/test/kotlin/com/visor/frame/ApiTest.kt', text),
  ).toEqual({ code: 0, output: '' });
});

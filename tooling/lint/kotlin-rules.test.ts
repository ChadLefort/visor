import { expect, test } from 'bun:test';

import { inCheckout, lintResult } from './checkout.fixture';
import { runKotlinLint } from './kotlin-rules';

const FILE = 'apps/frame/android/src/main/kotlin/com/visor/frame/net/VisorApi.kt';

const lintKotlin = (file: string, text: string) =>
  inCheckout({ [file]: text }, (cwd) => lintResult(() => runKotlinLint(cwd)));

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

test('flags request text cut to a bare number on the line that puts it in the body', async () => {
  const text = [
    'val body = JSONObject().put("versionCode", versionCode)',
    'reason?.let { body.put("reason", it.take(200)) }',
    'device?.take(1_000)?.let { body.put("device", it) }',
  ].join('\n');

  const { code, output } = await lintKotlin(FILE, text);

  expect(code).toBe(1);
  expect(output).toContain(`  ${FILE}:2  reason?.let { body.put("reason", it.take(200)) }`);
  expect(output).toContain(`  ${FILE}:3  device?.take(1_000)?.let { body.put("device", it) }`);
  expect(output).not.toContain(`${FILE}:1:`);
});

test('lets a named limit and a cut away from a request body through', async () => {
  const text = [
    'reason?.let { body.put("reason", it.take(FrameWire.UPDATE_REASON_MAX)) }',
    'val shown = entity.armModes.take(2)',
    'body.put("days", days)',
  ].join('\n');

  expect(await lintKotlin(FILE, text)).toEqual({ code: 0, output: '' });
});

test('reads only the Android main sources', async () => {
  const text = 'fun todos() = get("/api/frame/todos")';

  expect(
    await lintKotlin('apps/frame/android/src/test/kotlin/com/visor/frame/ApiTest.kt', text),
  ).toEqual({ code: 0, output: '' });
});

import { expect, test } from 'bun:test';

import { findApiPaths } from './android-api-paths';

const FILE = 'apps/frame/android/src/main/kotlin/com/visor/frame/net/VisorApi.kt';

test('flags a string that starts with an API path, on its line', () => {
  const text = [
    'fun todos() =',
    '  get("/api/frame/todos")',
    'val raw = """/api/frame/stream"""',
  ].join('\n');

  expect(findApiPaths(FILE, text)).toEqual([
    { file: FILE, line: 2, text: '"/api/frame/todos"' },
    { file: FILE, line: 3, text: '"/api/frame/stream"' },
  ]);
});

test('leaves comments, char literals and paths built elsewhere alone', () => {
  const text = [
    '/** `GET "/api/frame/photo-source"`. */',
    '// See "/api/frame/pair".',
    "val quote = '\"'",
    'post(FramePaths.pair(), body)',
    'val url = "$origin${FrameWire.API_PATH}/"',
    'val site = "https://example.com/api/frame"',
  ].join('\n');

  expect(findApiPaths(FILE, text)).toEqual([]);
});

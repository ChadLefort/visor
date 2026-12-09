import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { checkoutFiles, ROOT } from '../repo';

const ANDROID_MAIN = /^apps\/frame\/android\/src\/main\/.*\.kt$/;

const TOKEN = /\/\*[\s\S]*?\*\/|\/\/[^\n]*|'(?:\\.|[^'\\\n])+'|"(?:\\.|[^"\\\n])*"/g;

type ApiPathViolation = { file: string; line: number; text: string };

export const findApiPaths = (file: string, text: string): ApiPathViolation[] =>
  [...text.matchAll(TOKEN)]
    .filter(([token]) => token.startsWith('"/api/'))
    .map(({ 0: token, index }) => ({
      file,
      line: text.slice(0, index).split('\n').length,
      text: token,
    }));

export const runAndroidApiPathLint = (cwd: string = ROOT) => {
  const violations = checkoutFiles(cwd)
    .filter((file) => ANDROID_MAIN.test(file))
    .flatMap((file) => findApiPaths(file, readFileSync(join(cwd, file), 'utf8')));

  if (violations.length === 0) return 0;

  console.error(
    [
      'Hand-written API paths in the Android frame:',
      ...violations.map(({ file, line, text }) => `  ${file}:${line}  ${text}`),
      "  Build the path with FramePaths, which apps/frame/android/tools/generate.ts makes from @visor/shared's FRAME_ROUTES.",
      '',
    ].join('\n'),
  );

  return 1;
};

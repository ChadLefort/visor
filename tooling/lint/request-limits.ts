import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { checkoutFiles, ROOT } from '../repo';

const KOTLIN_SOURCES = /^apps\/frame\/android\/src\/main\/.+\.kt$/;

const BARE_TAKE = /\.take\(\d[\d_]*\)/;

export const findBareRequestLimits = (text: string) =>
  text
    .split('\n')
    .flatMap((line, index) =>
      line.includes('.put("') && BARE_TAKE.test(line)
        ? [{ line: index + 1, text: line.trim() }]
        : [],
    );

export const runRequestLimitLint = (cwd: string = ROOT) => {
  const found = checkoutFiles(cwd)
    .filter((file) => KOTLIN_SOURCES.test(file))
    .flatMap((file) =>
      findBareRequestLimits(readFileSync(join(cwd, file), 'utf8')).map(
        ({ line, text }) => `  ${file}:${line}: ${text}`,
      ),
    );

  if (found.length === 0) {
    return 0;
  }

  console.error(
    [
      'Request text cut to a bare number:',
      ...found,
      "  Cut it to the server's limit, carried from packages/shared by apps/frame/android/tools/generate.ts.",
      '',
    ].join('\n'),
  );

  return 1;
};

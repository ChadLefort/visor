import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { checkoutFiles, ROOT } from '../repo';

const KOTLIN_SOURCES = /^apps\/frame\/android\/src\/main\/.+\.kt$/;

const TOKEN = /\/\*[\s\S]*?\*\/|\/\/[^\n]*|'(?:\\.|[^'\\\n])+'|"(?:\\.|[^"\\\n])*"/g;

const BARE_TAKE = /\.take\(\d[\d_]*\)/;

type Found = { line: number; text: string };

type KotlinRule = { problem: string; advice: string; find: (text: string) => Found[] };

const KOTLIN_RULES: KotlinRule[] = [
  {
    problem: 'Hand-written API paths in the Android frame:',
    advice:
      "Build the path with FramePaths, which apps/frame/android/tools/generate.ts makes from @visor/shared's FRAME_ROUTES.",
    find: (text) =>
      [...text.matchAll(TOKEN)]
        .filter(([token]) => token.startsWith('"/api/'))
        .map(({ 0: token, index }) => ({
          line: text.slice(0, index).split('\n').length,
          text: token,
        })),
  },
  {
    problem: 'Request text cut to a bare number:',
    advice:
      "Cut it to the server's limit, carried from packages/shared by apps/frame/android/tools/generate.ts.",
    find: (text) =>
      text
        .split('\n')
        .map((line, index) => ({ line: index + 1, text: line.trim() }))
        .filter(({ text: line }) => line.includes('.put("') && BARE_TAKE.test(line)),
  },
];

export const runKotlinLint = (cwd: string = ROOT) => {
  const sources = checkoutFiles(cwd)
    .filter((file) => KOTLIN_SOURCES.test(file))
    .map((file) => ({ file, text: readFileSync(join(cwd, file), 'utf8') }));

  const reports = KOTLIN_RULES.flatMap(({ problem, advice, find }) => {
    const found = sources.flatMap(({ file, text }) =>
      find(text).map((each) => `  ${file}:${each.line}  ${each.text}`),
    );

    return found.length ? [[problem, ...found, `  ${advice}`, ''].join('\n')] : [];
  });

  for (const report of reports) console.error(report);

  return reports.length ? 1 : 0;
};

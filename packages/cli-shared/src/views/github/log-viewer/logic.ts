import { parseGithubLogLine } from '@visor/cli-shared/features/github/log-parser';
import type { GithubLogLine } from '@visor/cli-shared/features/github/log-parser';

export type VisibleGithubLogLine = GithubLogLine & {
  lineNumber: number;
};

export const githubLogLines = (log: string) =>
  log.split('\n').flatMap((raw, index): VisibleGithubLogLine[] => {
    const line = parseGithubLogLine(raw);

    return line ? [{ ...line, lineNumber: index + 1 }] : [];
  });

export const filteredLines = (lines: readonly VisibleGithubLogLine[], filter: string) => {
  const wanted = filter.toLowerCase();

  return lines.filter(({ text }) => text.toLowerCase().includes(wanted));
};

const EXCERPT = 12;

const isError = ({ text }: VisibleGithubLogLine) => text.startsWith('ERROR: ');

export const logExcerpt = (lines: readonly VisibleGithubLogLine[]) => {
  const failed = lines.findLastIndex(isError);
  const end = failed < 0 ? lines.length : failed + 1;

  return lines.slice(Math.max(0, end - EXCERPT), end);
};

export const buildGithubLogContentKeys = (lines: VisibleGithubLogLine[]) => {
  const lineKeyCounts = new Map<string, number>();

  return lines.map((line) => {
    const signature = `${line.text}-${line.color}-${line.segments.length}`;
    const occurrence = lineKeyCounts.get(signature) ?? 0;

    lineKeyCounts.set(signature, occurrence + 1);

    return { line, key: `${signature}-${occurrence}` };
  });
};

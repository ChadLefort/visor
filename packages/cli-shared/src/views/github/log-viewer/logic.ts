import type { fetchJobLog } from '@visor/cli-shared/features/github/api';
import { parseGithubLogLine } from '@visor/cli-shared/features/github/log-parser';
import type { GithubLogLine } from '@visor/cli-shared/features/github/log-parser';
import { useMemo } from 'react';

export type VisibleGithubLogLine = GithubLogLine & {
  lineNumber: number;
};

export const useGithubLogLines = (
  data: Awaited<ReturnType<typeof fetchJobLog>> | null,
  filter: string,
) => {
  const allLines = useMemo(() => {
    if (!data?.ok) return [];

    return data.data
      .split('\n')
      .map((raw, index) => {
        const line = parseGithubLogLine(raw);

        if (!line) return null;

        return { ...line, lineNumber: index + 1 };
      })
      .filter((line): line is VisibleGithubLogLine => line !== null);
  }, [data]);

  const lines = useMemo(() => {
    if (!filter) return allLines;

    const lower = filter.toLowerCase();

    return allLines.filter((line) => line.text.toLowerCase().includes(lower));
  }, [allLines, filter]);

  return { allLines, lines };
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

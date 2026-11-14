import { useQuery } from '@tanstack/react-query';
import { ErrorMessage } from '@visor/cli-shared/components/ErrorMessage';
import { FilterInput } from '@visor/cli-shared/components/FilterInput';
import { KeyHint } from '@visor/cli-shared/components/KeyHint';
import { PaneLoader } from '@visor/cli-shared/components/PaneLoader';
import { fetchJobLog } from '@visor/cli-shared/features/github/api';
import { useVimScroll } from '@visor/cli-shared/hooks/useVimScroll';
import { GithubLogContent } from '@visor/cli-shared/views/github/GithubLogContent';
import { getGithubLogError } from '@visor/cli-shared/views/github/log-viewer/error';
import { useGithubLogLines } from '@visor/cli-shared/views/github/log-viewer/logic';
import { useState } from 'react';

import { useGithubLogViewerKeyboard } from './log-viewer/keyboard';

type GithubLogViewerProps = {
  repo: string;
  jobId: number;
  jobName: string;
  onBack: () => void;
};

const githubLogViewerHints = [
  { key: 'j/k', label: 'Scroll' },
  { key: 'J/K', label: 'Fast' },
  { key: 'd/u', label: 'Half-page' },
  { key: 'g/G', label: 'Top/Bottom' },
  { key: '/', label: 'Filter' },
  { key: 'n', label: 'Line #' },
  { key: 'h', label: 'Back' },
];

const hasGithubLogError = (data: Awaited<ReturnType<typeof fetchJobLog>> | null) =>
  Boolean(data && !data.ok);

const getFilterStatus = (filter: string, visibleLineCount: number, totalLineCount: number) =>
  filter ? `${visibleLineCount}/${totalLineCount} lines` : '';

const useGithubLogBackHandler =
  (filter: string, setFilter: (value: string) => void, onBack: () => void) => () => {
    if (!filter) return onBack();

    setFilter('');
  };

export const GithubLogViewer = ({ repo, jobId, jobName, onBack }: GithubLogViewerProps) => {
  const {
    data = null,
    isFetching: loading,
    error,
  } = useQuery({
    queryKey: ['github-job-log', repo, jobId],
    queryFn: () => fetchJobLog(jobId, repo),
  });

  const [filter, setFilter] = useState('');
  const [searching, setSearching] = useState(false);
  const [showLineNumbers, setShowLineNumbers] = useState(false);
  const handleBack = useGithubLogBackHandler(filter, setFilter, onBack);

  const { scrollboxRef, viewportHeight } = useVimScroll({
    enabled: !searching,
    onBack: handleBack,
  });

  const { allLines, lines } = useGithubLogLines(data, filter);
  const filterStatus = getFilterStatus(filter, lines.length, allLines.length);

  useGithubLogViewerKeyboard({
    searching,
    filter,
    onBack,
    setFilter,
    setSearching,
    setShowLineNumbers,
  });

  if (loading) return <PaneLoader label={`Loading logs for ${jobName}...`} />;

  if (error || hasGithubLogError(data)) {
    return (
      <ErrorMessage
        message={getGithubLogError({ error, data })}
        hint="Log may not be available yet"
        onBack={onBack}
      />
    );
  }

  return (
    <box flexDirection="column" flexGrow={1} gap={1}>
      <FilterInput
        value={filter}
        focused={searching}
        onInput={setFilter}
        placeholder="Filter logs..."
        idlePlaceholder="Press / to filter"
        statusText={filterStatus}
        paddingLeft={0}
      />
      <GithubLogContent
        lines={lines}
        showLineNumbers={showLineNumbers}
        scrollboxRef={scrollboxRef}
        viewportHeight={viewportHeight}
      />
      <KeyHint hints={githubLogViewerHints} />
    </box>
  );
};

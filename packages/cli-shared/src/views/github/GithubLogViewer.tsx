import { useQuery } from '@tanstack/react-query';
import { usePane } from '@visor/cli-shared/app/pane';
import { ErrorMessage } from '@visor/cli-shared/components/ErrorMessage';
import { FilterInput } from '@visor/cli-shared/components/FilterInput';
import { Hints } from '@visor/cli-shared/components/Hints';
import { PaneLoader } from '@visor/cli-shared/components/PaneLoader';
import { useGithubQueries } from '@visor/cli-shared/features/github/queries';
import { useVimScroll } from '@visor/cli-shared/hooks/useVimScroll';
import { hintsOf, SCROLLS } from '@visor/cli-shared/navigation/moves';
import type { PaneMove } from '@visor/cli-shared/navigation/moves';
import { useOpenKeys } from '@visor/cli-shared/shortcuts/open-keys';
import { GithubLogContent } from '@visor/cli-shared/views/github/GithubLogContent';
import { useState } from 'react';

import { useGithubLogViewerKeyboard } from './log-viewer/keyboard';
import { filteredLines, githubLogLines } from './log-viewer/logic';

type GithubLogViewerProps = {
  repo: string;
  jobId: number;
  jobName: string;
  onBack: () => void;
};

const SCROLL_HINTS: PaneMove[] = [
  SCROLLS,
  { key: 'J/K', label: 'Fast' },
  { key: 'd/u', label: 'Half-page' },
  { key: 'g/G', label: 'Top/Bottom' },
];

const getFilterStatus = (filter: string, visibleLineCount: number, totalLineCount: number) =>
  filter ? `${visibleLineCount}/${totalLineCount} lines` : '';

const useGithubLogBackHandler =
  (filter: string, setFilter: (value: string) => void, onBack: () => void) => () => {
    if (!filter) return onBack();

    setFilter('');
  };

export const GithubLogViewer = ({ repo, jobId, jobName, onBack }: GithubLogViewerProps) => {
  const { data = '', isPending, error } = useQuery(useGithubQueries().log(repo, jobId));

  const openKeys = useOpenKeys();
  const { width } = usePane();
  const [filter, setFilter] = useState('');
  const [searching, setSearching] = useState(false);
  const [showLineNumbers, setShowLineNumbers] = useState(false);
  const handleBack = useGithubLogBackHandler(filter, setFilter, onBack);

  const { scrollboxRef, viewportHeight } = useVimScroll({
    enabled: !searching,
    onBack: handleBack,
  });

  const allLines = githubLogLines(data);
  const lines = filteredLines(allLines, filter);
  const filterStatus = getFilterStatus(filter, lines.length, allLines.length);

  const moves: PaneMove[] = [
    { key: '/', label: 'Filter', run: () => setSearching(true) },
    { key: 'n', label: 'Line numbers', run: () => setShowLineNumbers((shown) => !shown) },
    ...SCROLL_HINTS,
  ];

  useGithubLogViewerKeyboard({ searching, setSearching, moves });

  if (isPending) return <PaneLoader label={`Loading logs for ${jobName}...`} />;

  if (error) {
    return (
      <ErrorMessage message={error.message} hint="Log may not be available yet" onBack={onBack} />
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
      <Hints
        hints={hintsOf(moves)}
        always={{ key: 'space', label: 'Keys', run: openKeys }}
        width={width}
      />
    </box>
  );
};

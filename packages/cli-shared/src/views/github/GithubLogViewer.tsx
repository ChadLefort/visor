import type { ScrollBoxRenderable } from '@opentui/core';
import { useQuery } from '@tanstack/react-query';
import { usePane } from '@visor/cli-shared/app/pane';
import { Hints } from '@visor/cli-shared/components/Hints';
import { PaneLoader } from '@visor/cli-shared/components/PaneLoader';
import { useGithubQueries } from '@visor/cli-shared/features/github/queries';
import { hintsOf, SCROLLS } from '@visor/cli-shared/navigation/moves';
import type { PaneMove } from '@visor/cli-shared/navigation/moves';
import { Says } from '@visor/cli-shared/page/Says';
import { useOpenKeys } from '@visor/cli-shared/shortcuts/open-keys';
import { useHex } from '@visor/cli-shared/theme/colors';
import { icons } from '@visor/cli-shared/theme/icons';
import { GithubLogContent } from '@visor/cli-shared/views/github/GithubLogContent';
import { useRef, useState } from 'react';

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

const CHROME = 4;
const MIN_VISIBLE = 10;
const FILTER_WIDTH = 40;

export const GithubLogViewer = ({ repo, jobId, jobName, onBack }: GithubLogViewerProps) => {
  const { data = '', isPending, error } = useQuery(useGithubQueries().log(repo, jobId));

  const openKeys = useOpenKeys();
  const hex = useHex();
  const box = useRef<ScrollBoxRenderable>(null);
  const { width, height } = usePane();
  const [filter, setFilter] = useState('');
  const [searching, setSearching] = useState(false);
  const [showLineNumbers, setShowLineNumbers] = useState(false);

  const allLines = githubLogLines(data);
  const lines = filteredLines(allLines, filter);

  const moves: PaneMove[] = [
    { key: '/', label: 'Filter', run: () => setSearching(true) },
    { key: 'n', label: 'Line numbers', run: () => setShowLineNumbers((shown) => !shown) },
    ...SCROLL_HINTS,
  ];

  useGithubLogViewerKeyboard({
    box,
    searching,
    setSearching,
    moves,
    onBack: () => (filter ? setFilter('') : onBack()),
  });

  if (isPending) return <PaneLoader label={`Loading logs for ${jobName}...`} />;

  if (error) {
    return (
      <box flexDirection="column">
        <Says text={error.message} failed />
        <Says text="The log may not be available yet" />
        <Hints hints={[{ key: 'esc', label: 'Back', run: onBack }]} width={width} />
      </box>
    );
  }

  return (
    <box flexDirection="column" flexGrow={1} gap={1}>
      <box flexDirection="row" gap={1} height={1} flexShrink={0}>
        <text fg={hex.primary}>{`${icons.search} `}</text>
        <input
          focused={searching}
          value={filter}
          placeholder={searching ? 'Filter logs...' : 'Press / to filter'}
          onInput={setFilter}
          width={FILTER_WIDTH}
          textColor={hex.text}
          backgroundColor={hex.inputBg}
          cursorColor={hex.primary}
        />
        {filter && <text fg={hex.muted}>{`${lines.length}/${allLines.length} lines`}</text>}
      </box>
      <GithubLogContent
        lines={lines}
        showLineNumbers={showLineNumbers}
        box={box}
        height={Math.max(MIN_VISIBLE, height - CHROME)}
      />
      <Hints
        hints={hintsOf(moves)}
        always={{ key: 'space', label: 'Keys', run: openKeys }}
        width={width}
      />
    </box>
  );
};

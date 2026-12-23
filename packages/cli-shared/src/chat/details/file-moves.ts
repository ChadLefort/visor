import type { PaneMove } from '@visor/cli-shared/navigation/moves';

export const closeMoves = (close: () => void): PaneMove[] => [
  { key: 'q', label: 'Back', run: close },
  { key: 'esc', run: close },
];

export const fileMoves = (step: (by: number) => void): PaneMove[] => {
  const next = () => step(1);
  const back = () => step(-1);

  return [
    { key: 'J/K', label: 'Other files' },
    { key: 'J', run: next },
    { key: 'L', run: next },
    { key: 'K', run: back },
    { key: 'H', run: back },
  ];
};

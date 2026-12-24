import { errorMessage } from '@visor/cli-shared/error-message';
import type { PageRow } from '@visor/cli-shared/page/rows';
import { Says } from '@visor/cli-shared/page/Says';

export const CHECK_AGAIN = { key: 'r', label: 'Check again' };

export const saysRow = (id: string, text: string, gap = 0): PageRow => ({
  id: `says ${id}`,
  gap,
  start: <Says text={text} />,
});

export const checkingRow = (what: string) => saysRow('checking', `${what}...`);

export const failedRow = (error: Error): PageRow => ({
  id: 'says failed',
  start: <Says text={errorMessage(error)} failed />,
});

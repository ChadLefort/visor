import type { UseQueryResult } from '@tanstack/react-query';
import { PaneLoader } from '@visor/cli-shared/components/PaneLoader';
import type { ReactNode } from 'react';

import { ErrorMessage } from './ErrorMessage';

type AsyncResultViewProps<T> = {
  query: UseQueryResult<T>;
  loadingLabel: string;
  errorHint?: string;
  onBack: () => void;
  renderData: (data: T) => ReactNode;
};

/** A query's loader, error or data. A refresh shows the loader too, so the view starts again. */
export const AsyncResultView = <T,>({
  query,
  loadingLabel,
  errorHint,
  onBack,
  renderData,
}: AsyncResultViewProps<T>) => {
  if (query.isFetching || query.status === 'pending') return <PaneLoader label={loadingLabel} />;

  if (query.status === 'error') {
    return <ErrorMessage message={query.error.message} hint={errorHint} onBack={onBack} />;
  }

  return renderData(query.data);
};

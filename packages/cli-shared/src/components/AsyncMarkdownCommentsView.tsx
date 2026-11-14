import { useQuery } from '@tanstack/react-query';
import { resultQuery } from '@visor/cli-shared/query-client';
import type { Result } from '@visor/cli-shared/types/result';

import { AsyncResultView } from './AsyncResultView';
import { MarkdownCommentsView } from './MarkdownCommentsView';

type MarkdownComment = {
  key: string;
  author: string;
  createdAt: string;
  body: string;
};

type AsyncMarkdownCommentsViewProps<T> = {
  fetcher: () => Promise<Result<T>>;
  queryKey: readonly unknown[];
  loadingLabel: string;
  errorHint: string;
  icon: string;
  onBack: () => void;
  getTitle: (value: T) => string;
  getComments: (value: T) => MarkdownComment[];
};

export const AsyncMarkdownCommentsView = <T,>({
  fetcher,
  queryKey,
  loadingLabel,
  errorHint,
  icon,
  onBack,
  getTitle,
  getComments,
}: AsyncMarkdownCommentsViewProps<T>) => {
  const query = useQuery(resultQuery(queryKey, fetcher));

  return (
    <AsyncResultView
      query={query}
      loadingLabel={loadingLabel}
      errorHint={errorHint}
      onBack={onBack}
      renderData={(data) => (
        <MarkdownCommentsView
          icon={icon}
          title={getTitle(data)}
          comments={getComments(data)}
          onBack={onBack}
        />
      )}
    />
  );
};

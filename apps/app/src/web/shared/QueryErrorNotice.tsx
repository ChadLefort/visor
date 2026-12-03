import { errorText } from '@visor/ui/api';
import { ErrorNotice } from '@visor/ui/feedback/ErrorNotice';
import type { FC } from 'react';

type FailedQuery = { error: unknown; refetch: () => Promise<unknown> };

export const QueryErrorNotice: FC<{ query: FailedQuery }> = ({ query }) => (
  <ErrorNotice retry={() => void query.refetch()}>{errorText(query.error)}</ErrorNotice>
);

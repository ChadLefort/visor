import { errorText } from '@visor/ui/api';
import { ErrorNotice } from '@visor/ui/ErrorNotice';
import type { FC } from 'react';

type FailedQuery = { error: unknown; refetch: () => Promise<unknown> };

/** Why a read failed, with Try again reading it once more. */
export const QueryErrorNotice: FC<{ query: FailedQuery }> = ({ query }) => (
  <ErrorNotice retry={() => void query.refetch()}>{errorText(query.error)}</ErrorNotice>
);

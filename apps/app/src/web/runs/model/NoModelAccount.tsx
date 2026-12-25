import { NO_MODEL_ACCOUNT } from '@visor/shared/models/model-availability';
import type { FC } from 'react';

import { ProvidersLink } from './ProvidersLink';

export const NoModelAccount: FC = () => (
  <>
    {NO_MODEL_ACCOUNT} <ProvidersLink>Sign in under Providers</ProvidersLink>
  </>
);

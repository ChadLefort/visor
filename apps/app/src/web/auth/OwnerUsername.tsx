import type { FC } from 'react';

import { useSession } from './queries';

export const OwnerUsername: FC = () => {
  const username = useSession().data?.owner?.username ?? '';

  return (
    <input type="text" name="username" autoComplete="username" value={username} readOnly hidden />
  );
};

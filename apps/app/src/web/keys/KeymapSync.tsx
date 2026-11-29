import type { FC } from 'react';

import { useSession } from '~/web/auth/queries';

import { useKeymapSync } from './hooks';

const SignedInKeymapSync: FC = () => {
  useKeymapSync();

  return null;
};

export const KeymapSync: FC = () => {
  const session = useSession().data;

  return session?.authenticated || session?.requiresAuth === false ? <SignedInKeymapSync /> : null;
};

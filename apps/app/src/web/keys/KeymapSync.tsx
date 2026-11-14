import type { FC } from 'react';

import { useSession } from '@/web/auth/queries';

import { useKeymapSync } from './hooks';

const SignedInKeymapSync: FC = () => {
  useKeymapSync();

  return null;
};

/**
 * The owner's keys, Vim mode and the Mac app's menus follow the dashboard on every page once
 * signed in, Settings included.
 */
export const KeymapSync: FC = () => {
  const session = useSession().data;

  return session?.authenticated || session?.requiresAuth === false ? <SignedInKeymapSync /> : null;
};

import { lazy, Suspense } from 'react';
import type { FC } from 'react';

import { useSideChat } from './side-chat';

const SideChatDrawer = lazy(() =>
  import('./SideChatDrawer').then((module) => ({ default: module.SideChatDrawer })),
);

export const SideChat: FC = () => {
  const key = useSideChat();

  if (!key) return null;

  return (
    <Suspense fallback={null}>
      <SideChatDrawer key={key} chatKey={key} />
    </Suspense>
  );
};

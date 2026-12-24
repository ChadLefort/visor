import { useLayoutEffect, useRef } from 'react';
import type { FC, ReactNode } from 'react';

import { fromEnd } from '../useConversationScroll';

const END_SLACK_PX = 24;

type OutputBoxProps = { running: boolean; children: ReactNode };

export const OutputBox: FC<OutputBoxProps> = ({ running, children }) => {
  const box = useRef<HTMLDivElement>(null);
  const following = useRef(running);

  useLayoutEffect(() => {
    if (following.current && box.current) box.current.scrollTop = box.current.scrollHeight;
  });

  return (
    <div
      ref={box}
      className="activity-output"
      onScroll={({ currentTarget }) => {
        following.current = fromEnd(currentTarget) < END_SLACK_PX;
      }}
    >
      {children}
    </div>
  );
};

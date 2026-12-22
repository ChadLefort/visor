import { TextAttributes } from '@opentui/core';
import { useTerminalDimensions } from '@opentui/react';
import { Line } from '@visor/cli-shared/components/Line';
import { press } from '@visor/cli-shared/components/press';
import { useHex } from '@visor/cli-shared/theme/colors';
import { icons } from '@visor/cli-shared/theme/icons';
import { useEffect, useState } from 'react';

import { useChat } from '../screen/store';

const useClock = () => {
  const [now, setNow] = useState(() => new Date());

  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 1000);

    return () => clearInterval(timer);
  }, []);

  return now.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
};

type ChatTitleProps = { waiting: number; project?: string; branch?: string };

const PROJECT_FITS_AT = 80;

export const ChatTitle = ({ waiting, project, branch }: ChatTitleProps) => {
  const hex = useHex();
  const clock = useClock();
  const { width } = useTerminalDimensions();
  const open = useChat((state) => state.open);

  return (
    <box flexDirection="row" justifyContent="space-between" height={1} flexShrink={0} paddingX={1}>
      <box flexDirection="row" gap={3} flexShrink={0}>
        <text fg={hex.primary}>V I S O R</text>
        {waiting > 0 && (
          <text onMouseUp={press(() => open('needs-you'))}>
            <span fg={hex.warn}>{`${icons.shield}  `}</span>
            <span fg={hex.text} attributes={TextAttributes.BOLD}>
              {waiting}
            </span>
            <span fg={hex.muted}>{waiting === 1 ? ' needs you' : ' need you'}</span>
          </text>
        )}
      </box>
      <box flexDirection="row" gap={2} flexShrink={1}>
        {branch && <Line fg={hex.blue}>{`${icons.gitBranch} ${branch}`}</Line>}
        {project && width >= PROJECT_FITS_AT && (
          <text fg={hex.muted} flexShrink={0}>{`${icons.worktree}  ${project}`}</text>
        )}
        <text fg={hex.muted} flexShrink={0}>{`${icons.clock}  ${clock}`}</text>
      </box>
    </box>
  );
};

import { TextAttributes } from '@opentui/core';
import { Line } from '@visor/cli-shared/components/Line';
import { press } from '@visor/cli-shared/components/press';
import { useHex } from '@visor/cli-shared/theme/colors';
import { icons } from '@visor/cli-shared/theme/icons';
import type { ShownNotice } from '@visor/shared/notifications/push';
import { useEffect } from 'react';

import { useChat } from '../screen/store';

const SHOWN = 3;
const SHOWN_MS = 10_000;

type NoticeProps = { notice: ShownNotice; inFront: boolean; onOpen: (notice: ShownNotice) => void };

const Notice = ({ notice, inFront, onOpen }: NoticeProps) => {
  const hex = useHex();
  const dropNotices = useChat((state) => state.dropNotices);
  const { title, body, tag } = notice;

  useEffect(() => {
    if (!inFront) return;

    const timer = setTimeout(() => dropNotices([tag]), SHOWN_MS);

    return () => clearTimeout(timer);
  }, [inFront, tag, dropNotices]);

  return (
    <box
      flexDirection="column"
      borderStyle="rounded"
      borderColor={hex.primary}
      backgroundColor={hex.focusBg}
      paddingX={1}
      onMouseUp={press(() => onOpen(notice))}
    >
      <Line fg={hex.text} attributes={TextAttributes.BOLD}>
        <span fg={hex.warn}>{icons.shield}</span>
        {`  ${title}`}
      </Line>
      {body && (
        <Line fg={hex.muted} paddingLeft={3}>
          {body}
        </Line>
      )}
    </box>
  );
};

type NoticesProps = Omit<NoticeProps, 'notice'>;

export const Notices = (props: NoticesProps) => {
  const notices = useChat((state) => state.notices);

  if (!notices.length) return null;

  return (
    <box position="absolute" top={2} right={1} width={46} flexDirection="column" zIndex={25}>
      {notices.slice(-SHOWN).map((notice) => (
        <Notice key={notice.tag} notice={notice} {...props} />
      ))}
    </box>
  );
};

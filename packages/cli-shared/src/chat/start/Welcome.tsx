import { TextAttributes } from '@opentui/core';
import { FRAME_MS, useFrame } from '@visor/cli-shared/components/frames';
import { Logo } from '@visor/cli-shared/components/Logo';
import { useHex } from '@visor/cli-shared/theme/colors';
import { icons } from '@visor/cli-shared/theme/icons';
import { greeting } from '@visor/shared/home/greeting';
import { useState } from 'react';

import type { Connection } from '../backend/live';
import type { ChatGroup } from '../sidebar/chat-groups';
import { ChatList } from '../sidebar/ChatList';

const LOGO_ROWS = 8;

const Mascot = ({ width }: { width: number }) => {
  const elapsed = useFrame() * FRAME_MS;

  return (
    <box alignItems="center" flexShrink={0}>
      <Logo width={width} height={LOGO_ROWS} elapsed={elapsed} />
    </box>
  );
};

const useGreeting = () =>
  useState(() => {
    const now = new Date();

    return greeting({ hour: now.getHours(), weekday: now.getDay() });
  })[0];

const listRows = (groups: readonly ChatGroup[]) =>
  groups.reduce(
    (rows, { id, items }) => rows + 1 + items.length * (id === 'needs-you' ? 2 : 1),
    groups.length - 1,
  );

type WelcomeProps = {
  project?: string;
  connection: Connection;
  recent: readonly ChatGroup[];
  width: number;
  tall: boolean;
};

export const Welcome = ({ project, connection, recent, width, tall }: WelcomeProps) => {
  const hex = useHex();
  const hello = useGreeting();

  return (
    <box flexDirection="column" flexGrow={1} flexShrink={1} width={width}>
      <box flexGrow={1} />
      {tall && <Mascot width={width} />}
      <box flexDirection="column" alignItems="center" flexShrink={0} paddingY={1}>
        <text fg={hex.text} attributes={TextAttributes.BOLD}>
          {hello}
        </text>
        {project && (
          <text fg={hex.muted}>
            {'in '}
            <span fg={hex.purple}>{project}</span>
          </text>
        )}
      </box>
      {connection.status === 'reconnecting' && (
        <text fg={hex.warn} alignSelf="center" flexShrink={0} wrapMode="word">
          {`${icons.warning}  ${connection.error ?? 'Lost Visor.'} Open the Visor app to carry on.`}
        </text>
      )}
      {recent.length > 0 && (
        <box flexShrink={1} height={listRows(recent)}>
          <ChatList pane="transcript" groups={recent} empty="" />
        </box>
      )}
      <box flexGrow={1} />
    </box>
  );
};

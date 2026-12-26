import { TextAttributes } from '@opentui/core';
import { glancing } from '@visor/cli-shared/mascot/gaze';
import { MarkPicture, Mascot } from '@visor/cli-shared/mascot/Mascot';
import { useHex } from '@visor/cli-shared/theme/colors';
import { icons } from '@visor/cli-shared/theme/icons';
import { greeting } from '@visor/shared/home/greeting';
import { useState } from 'react';

import type { Connection } from '../backend/live';

const MASCOT_ROWS = 8;

const useGreeting = () =>
  useState(() => {
    const now = new Date();

    return greeting({ hour: now.getHours(), weekday: now.getDay() });
  })[0];

type WelcomeProps = {
  project?: string;
  connection: Connection;
  width: number;
  tall: boolean;
};

export const Welcome = ({ project, connection, width, tall }: WelcomeProps) => {
  const hex = useHex();
  const hello = useGreeting();

  return (
    <box flexDirection="column" flexGrow={1} flexShrink={1} width={width}>
      <box flexGrow={1} />
      {tall && <Mascot rows={MASCOT_ROWS} gazeAt={glancing} Picture={MarkPicture} />}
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
          {`${icons.warning}  Lost Visor, trying again. ${connection.error ?? ''}`}
        </text>
      )}
      <box flexGrow={1} />
    </box>
  );
};

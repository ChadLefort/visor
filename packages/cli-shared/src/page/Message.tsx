import { TextAttributes } from '@opentui/core';
import { Prose } from '@visor/cli-shared/code/Prose';
import { useHex } from '@visor/cli-shared/theme/colors';
import { icons } from '@visor/cli-shared/theme/icons';

type MessageProps = { author: string; when: string; text: string };

export const Message = ({ author, when, text }: MessageProps) => {
  const hex = useHex();

  return (
    <box flexDirection="column" flexGrow={1} flexShrink={1}>
      <text wrapMode="none">
        <span fg={hex.purple}>{icons.user}</span>
        <span fg={hex.text} attributes={TextAttributes.BOLD}>
          {`  ${author}`}
        </span>
        <span fg={hex.muted}>{`  ${when}`}</span>
      </text>
      <box flexDirection="column" paddingLeft={3}>
        <Prose text={text} quiet />
      </box>
    </box>
  );
};

import { Line } from '@visor/cli-shared/components/Line';
import { press } from '@visor/cli-shared/components/press';
import { useHex } from '@visor/cli-shared/theme/colors';

import { attachmentWords } from '../drafts/attachments';
import type { ShownAttachment } from '../drafts/attachments';

type AttachmentRowProps = {
  attachment: ShownAttachment;
  selected: boolean;
  onPress: () => void;
};

export const AttachmentRow = ({ attachment, selected, onPress }: AttachmentRowProps) => {
  const hex = useHex();
  const { icon, name, about } = attachmentWords(attachment);

  return (
    <box
      flexDirection="row"
      backgroundColor={selected ? hex.focusBg : undefined}
      onMouseUp={press(onPress)}
    >
      <Line fg={selected ? hex.primary : hex.secondary}>
        <span fg={hex.purple}>{`${icon}  `}</span>
        {name}
        <span fg={hex.muted}>{`  ${about}`}</span>
      </Line>
    </box>
  );
};

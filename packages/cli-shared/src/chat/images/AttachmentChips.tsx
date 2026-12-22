import { press } from '@visor/cli-shared/components/press';
import { Spin } from '@visor/cli-shared/components/Spin';
import { useHex } from '@visor/cli-shared/theme/colors';

import type { Uploading } from '../screen/drafts';
import { clip } from '../window/clip';
import { attachmentWords, shownAttachment } from './attachments';
import type { Attachment } from './attachments';
import { useAttachments } from './useAttachments';
import { useOpenAttachment } from './useOpenAttachment';

const NAME_SHOWN = 24;

type AttachmentChipsProps = {
  draftKey: string;
  attachments: readonly Attachment[];
  uploading: readonly Uploading[];
};

export const AttachmentChips = ({ draftKey, attachments, uploading }: AttachmentChipsProps) => {
  const hex = useHex();
  const { remove } = useAttachments(draftKey);
  const open = useOpenAttachment();

  return (
    <box flexDirection="row" flexWrap="wrap" columnGap={1} flexShrink={0}>
      {attachments.map((attachment, index) => {
        const shown = shownAttachment(attachment, index);
        const { icon, name, about } = attachmentWords(shown);

        return (
          <box key={attachment.id} flexDirection="row" flexShrink={0} backgroundColor={hex.focusBg}>
            <text fg={hex.text} wrapMode="none" onMouseUp={press(() => open(shown))}>
              <span fg={hex.purple}>{` ${icon}  `}</span>
              {clip(name, NAME_SHOWN)}
              <span fg={hex.muted}>{`  ${clip(about, NAME_SHOWN)}`}</span>
            </text>
            <text fg={hex.muted} onMouseUp={press(() => remove(attachment.id))}>
              {' × '}
            </text>
          </box>
        );
      })}
      {uploading.map(({ id, name }) => (
        <text key={id} fg={hex.muted} bg={hex.focusBg} wrapMode="none" flexShrink={0}>
          {' '}
          <Spin color={hex.info} />
          {`  ${clip(name, NAME_SHOWN)} `}
        </text>
      ))}
    </box>
  );
};

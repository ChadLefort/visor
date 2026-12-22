import { press } from '@visor/cli-shared/components/press';
import { Spin } from '@visor/cli-shared/components/Spin';
import { useHex } from '@visor/cli-shared/theme/colors';

import { attachmentWords, shownAttachment } from '../drafts/attachments';
import type { Attachment, DraftAttachment, WaitingAttachment } from '../drafts/attachments';
import { clip } from '../window/clip';
import { useAttachments } from './useAttachments';
import { useOpenAttachment } from './useOpenAttachment';

const NAME_SHOWN = 24;

const Waiting = ({ becomes, name }: WaitingAttachment) => {
  const hex = useHex();

  return (
    <text fg={hex.muted} wrapMode="none">
      {' '}
      <Spin color={hex.info} />
      {`  ${clip(name ?? becomes, NAME_SHOWN)}`}
    </text>
  );
};

const Ready = ({ attachment, index }: { attachment: Attachment; index: number }) => {
  const hex = useHex();
  const open = useOpenAttachment();
  const shown = shownAttachment(attachment, index);
  const { icon, name, about } = attachmentWords(shown);

  return (
    <text fg={hex.text} wrapMode="none" onMouseUp={press(() => open(shown))}>
      <span fg={hex.purple}>{` ${icon}  `}</span>
      {clip(name, NAME_SHOWN)}
      <span fg={hex.muted}>{`  ${clip(about, NAME_SHOWN)}`}</span>
    </text>
  );
};

type AttachmentChipsProps = { draftKey: string; attachments: readonly DraftAttachment[] };

export const AttachmentChips = ({ draftKey, attachments }: AttachmentChipsProps) => {
  const hex = useHex();
  const { remove } = useAttachments(draftKey);

  return (
    <box flexDirection="row" flexWrap="wrap" columnGap={1} flexShrink={0}>
      {attachments.map((attachment, index) => (
        <box key={attachment.id} flexDirection="row" flexShrink={0} backgroundColor={hex.focusBg}>
          {attachment.kind === 'waiting' ? (
            <Waiting {...attachment} />
          ) : (
            <Ready attachment={attachment} index={index} />
          )}
          <text fg={hex.muted} onMouseUp={press(() => remove(attachment.id))}>
            {' × '}
          </text>
        </box>
      ))}
    </box>
  );
};

import { decodePasteBytes } from '@opentui/core';
import type { PasteEvent, TextareaRenderable } from '@opentui/core';
import { useToast } from '@visor/cli-shared/components/Toast';
import { MAX_MESSAGE_LENGTH } from '@visor/shared/chats/messages';
import type { RefObject } from 'react';

import { useRun } from '../conversation/useRun';
import { pastedPaths } from '../images/pasted-paths';
import { hasClipboardImage } from '../images/read-image';
import { useAttachments } from '../images/useAttachments';
import { isShell } from './shell-mode';

type PasteOptions = {
  box: RefObject<TextareaRenderable | null>;
  draftKey: string;
  takesFiles?: boolean;
};

export const TOO_LONG = `A message holds up to ${MAX_MESSAGE_LENGTH.toLocaleString('en-US')} characters.`;

export const usePaste = ({ box, draftKey, takesFiles }: PasteOptions) => {
  const attach = useAttachments(draftKey);
  const run = useRun();
  const { toast } = useToast();

  const pastedFiles = (pasted: string) => {
    if (!takesFiles || isShell(box.current?.plainText ?? '')) return undefined;

    const paths = pastedPaths(pasted);

    if (paths) return () => attach.paths(paths);

    return pasted === '' && hasClipboardImage() ? attach.clipboard : undefined;
  };

  return (event: PasteEvent) => {
    const pasted = decodePasteBytes(event.bytes);
    const attachPasted = pastedFiles(pasted);

    if (attachPasted) {
      event.preventDefault();
      run(attachPasted);
    } else if ((box.current?.plainText.length ?? 0) + pasted.length > MAX_MESSAGE_LENGTH) {
      event.preventDefault();
      toast(TOO_LONG, 'error');
    }
  };
};

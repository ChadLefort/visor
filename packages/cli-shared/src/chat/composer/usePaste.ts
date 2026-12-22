import { decodePasteBytes } from '@opentui/core';
import type { PasteEvent, TextareaRenderable } from '@opentui/core';
import { useToast } from '@visor/cli-shared/components/Toast';
import { MAX_MESSAGE_LENGTH } from '@visor/shared/chats/messages';
import type { RefObject } from 'react';

import { useRun } from '../conversation/useRun';
import { imageAttacher } from '../images/image-attacher';
import { pastedImagePaths } from '../images/pasted-paths';
import { hasClipboardImage } from '../images/read-image';
import { useChatStore } from '../screen/store';
import { isShell } from './shell-mode';

type PasteOptions = {
  box: RefObject<TextareaRenderable | null>;
  draftKey: string;
  takesImages?: boolean;
};

export const TOO_LONG = `A message holds up to ${MAX_MESSAGE_LENGTH.toLocaleString('en-US')} characters.`;

export const usePaste = ({ box, draftKey, takesImages }: PasteOptions) => {
  const store = useChatStore();
  const run = useRun();
  const { toast } = useToast();

  const pastedImages = (pasted: string) => {
    if (!takesImages || isShell(box.current?.plainText ?? '')) return undefined;

    const attacher = imageAttacher(store, draftKey);
    const paths = pastedImagePaths(pasted);

    if (paths) return () => attacher.files(paths);

    return pasted === '' && hasClipboardImage() ? attacher.clipboard : undefined;
  };

  return (event: PasteEvent) => {
    const pasted = decodePasteBytes(event.bytes);
    const attach = pastedImages(pasted);

    if (attach) {
      event.preventDefault();
      run(attach);
    } else if ((box.current?.plainText.length ?? 0) + pasted.length > MAX_MESSAGE_LENGTH) {
      event.preventDefault();
      toast(TOO_LONG, 'error');
    }
  };
};

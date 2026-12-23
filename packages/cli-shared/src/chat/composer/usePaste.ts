import { decodePasteBytes } from '@opentui/core';
import type { PasteEvent, TextareaRenderable } from '@opentui/core';
import { useToast } from '@visor/cli-shared/components/Toast';
import { useRun } from '@visor/cli-shared/hooks/useRun';
import { MAX_MESSAGE_LENGTH } from '@visor/shared/chats/messages';
import { imageType } from '@visor/shared/images/local-images';
import type { RefObject } from 'react';

import { isShell } from '../drafts/shell-mode';
import { pastedPaths } from '../images/pasted-paths';
import { hasClipboardImage } from '../images/read-image';
import { useAttachments } from '../images/useAttachments';
import { useChatStore } from '../screen/store';
import { cursorIndex } from './draft-edits';

type PasteOptions = {
  box: RefObject<TextareaRenderable | null>;
  draftKey: string;
  takesFiles?: boolean;
};

export const TOO_LONG = `A message holds up to ${MAX_MESSAGE_LENGTH.toLocaleString('en-US')} characters.`;

export const usePaste = ({ box, draftKey, takesFiles }: PasteOptions) => {
  const store = useChatStore();
  const attach = useAttachments(draftKey);
  const run = useRun();
  const { toast } = useToast();

  const insert = (current: TextareaRenderable, pasted: string, paths: readonly string[]) => {
    const { editBuffer } = current;
    const start = current.getSelection()?.start;

    const at =
      start === undefined ? cursorIndex(current) : editBuffer.cellOffsetToStringIndex(start);

    current.insertText(pasted);
    store
      .getState()
      .keepPasted(draftKey, { text: current.plainText.slice(at, cursorIndex(current)), at, paths });
  };

  return (event: PasteEvent) => {
    const current = box.current;

    if (!current) return;

    const pasted = decodePasteBytes(event.bytes);
    const takes = takesFiles && !isShell(current.plainText);
    const paths = takes ? pastedPaths(pasted) : undefined;

    store.getState().keepPasted(draftKey);

    if (paths?.every((path) => imageType(path))) {
      event.preventDefault();
      run(() => attach.paths(paths));
    } else if (takes && pasted === '' && hasClipboardImage()) {
      event.preventDefault();
      run(attach.clipboard);
    } else if (current.plainText.length + pasted.length > MAX_MESSAGE_LENGTH) {
      event.preventDefault();
      toast(TOO_LONG, 'error');
    } else if (paths) {
      event.preventDefault();
      insert(current, pasted, paths);
    }
  };
};

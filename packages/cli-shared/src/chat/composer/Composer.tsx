import type { TextareaRenderable } from '@opentui/core';
import { press } from '@visor/cli-shared/components/press';
import { useHex } from '@visor/cli-shared/theme/colors';
import type { CliColors } from '@visor/cli-shared/theme/colors';
import type { FileMention } from '@visor/shared/code/file-mentions';
import { useRef, useState } from 'react';

import { AttachmentChips } from '../images/AttachmentChips';
import { attachmentsWith } from '../screen/drafts';
import type { Uploading } from '../screen/drafts';
import { useChat } from '../screen/store';
import type { SuggestionSources } from '../suggestions/suggestions';
import { SuggestMenu } from '../suggestions/SuggestMenu';
import type { Offer } from '../suggestions/useOffer';
import { MessageBox } from './MessageBox';
import { isShell } from './shell-mode';
import type { StatusPart } from './status-parts';
import { StatusLine } from './StatusLine';
import { useComposerKeys } from './useComposerKeys';
import { useDraftColors } from './useDraftColors';
import { usePaste } from './usePaste';

type ComposerProps = {
  draftKey: string;
  placeholder: string;
  parts: readonly StatusPart[];
  sources: SuggestionSources;
  offer?: Offer;
  blank?: boolean;
  takesFiles?: boolean;
  width: number;
  tall: boolean;
  onSend: (text: string) => boolean | void;
  onStop?: () => void;
  onLeave: () => void;
  onUp: () => void;
};

const NO_FILES: readonly FileMention[] = [];
const NO_UPLOADING: readonly Uploading[] = [];

const ROOMY_LINES = 3;

type BoxState = { vim: boolean; writing: boolean; shell: boolean; focused: boolean };

const boxLook = (hex: CliColors, { vim, writing, shell, focused }: BoxState) => {
  const edge = writing ? hex.primary : hex.blue;
  const badge = (label: string, color: string) => ({ label, color: focused ? color : hex.muted });

  if (shell) return { edge: hex.purple, badge: badge('bash', hex.purple) };

  if (!vim) return { edge };

  return {
    edge,
    badge: writing ? badge('INSERT', hex.success) : badge('NORMAL', hex.blue),
  };
};

const useBoxState = (draftKey: string, blank = false) => {
  const hex = useHex();
  const text = useChat((state) => state.drafts[draftKey] ?? '');
  const attachments = useChat((state) => state.attachments[draftKey]);
  const uploading = useChat((state) => state.uploading[draftKey]) ?? NO_UPLOADING;
  const files = useChat((state) => state.files[draftKey]) ?? NO_FILES;
  const vim = useChat((state) => state.vim);
  const writing = useChat((state) => state.mode === 'insert');
  const focused = useChat((state) => state.pane === 'composer' && !state.overlay && !state.leader);
  const shell = isShell(text);
  const shown = attachmentsWith(text, attachments);
  const { edge, badge } = boxLook(hex, { vim, writing, shell, focused });

  return {
    text,
    files,
    writing,
    focused,
    shell,
    badge,
    attachments: shown,
    uploading,
    edge: focused ? edge : hex.border,
    sendable: !uploading.length && (blank || text.trim() !== '' || shown.length > 0),
  };
};

export const Composer = (props: ComposerProps) => {
  const { draftKey, placeholder, parts, sources, blank, takesFiles, width, tall, onStop } = props;
  const box = useRef<TextareaRenderable>(null);
  const [cursor, setCursor] = useState(0);
  const state = useBoxState(draftKey, blank);
  const { text, files, writing, focused, shell, attachments, uploading, sendable } = state;
  const draft = useChat(({ draft: change }) => change);
  const write = useChat(({ write: start }) => start);
  const onPaste = usePaste({ box, draftKey, takesFiles });
  const syntaxStyle = useDraftColors({ box, text, sources, files });
  const { items, selected, pick, send } = useComposerKeys({ ...props, box, text, cursor });

  return (
    <box flexDirection="column" flexShrink={0}>
      {items.length > 0 && focused && (
        <SuggestMenu items={items} selected={selected} onPick={pick} />
      )}
      <box
        flexDirection="column"
        borderStyle="rounded"
        borderColor={state.edge}
        paddingX={1}
        gap={tall ? 1 : 0}
        onMouseUp={press(write)}
      >
        {attachments.length + uploading.length > 0 && (
          <AttachmentChips {...{ draftKey, attachments, uploading }} />
        )}
        <MessageBox
          key={draftKey}
          box={box}
          text={text}
          {...{ placeholder, focused, writing, shell, onPaste, syntaxStyle }}
          lines={tall ? ROOMY_LINES : 1}
          onText={(typed) => draft(draftKey, typed)}
          onCursor={setCursor}
        />
        <StatusLine
          parts={parts}
          width={width - 4}
          badge={state.badge}
          sendable={sendable}
          onSend={send}
          onStop={sendable ? undefined : onStop}
        />
      </box>
    </box>
  );
};

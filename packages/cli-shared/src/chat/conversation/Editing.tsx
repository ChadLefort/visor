import { useHex } from '@visor/cli-shared/theme/colors';
import { icons } from '@visor/cli-shared/theme/icons';

import { Composer } from '../composer/Composer';
import { draftKeyOf, useChat, useChatStore } from '../screen/store';
import type { ChatLayout } from '../window/layout';

export type Editor = {
  label: string;
  tip: string;
  placeholder: string;
  blank?: boolean;
  save: (text: string) => boolean;
};

const NOTHING = { commands: [] };

type EditingProps = { editor: Editor; layout: ChatLayout };

export const Editing = ({ editor, layout }: EditingProps) => {
  const hex = useHex();
  const store = useChatStore();
  const draftKey = useChat(draftKeyOf);
  const leave = () => store.getState().edit();

  return (
    <>
      <text fg={hex.primary} paddingX={1} flexShrink={0} wrapMode="word">
        {`${icons.pencil}  ${editor.label}`}
        <span fg={hex.muted}>{`  ${editor.tip}`}</span>
      </text>
      <Composer
        draftKey={draftKey}
        placeholder={editor.placeholder}
        parts={[]}
        sources={NOTHING}
        blank={editor.blank}
        width={layout.columnWidth}
        tall={layout.tall}
        onSend={(text) => {
          const saved = editor.save(text);

          if (saved) leave();

          return saved;
        }}
        onEscape={leave}
        onUp={() => store.getState().focus('transcript')}
      />
    </>
  );
};

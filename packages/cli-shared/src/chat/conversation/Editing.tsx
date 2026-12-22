import { useHex } from '@visor/cli-shared/theme/colors';
import { icons } from '@visor/cli-shared/theme/icons';

import { Composer } from '../composer/Composer';
import type { ChatLayout } from '../screen/layout';
import { draftKeyOf, useChat, useChatStore } from '../screen/store';
import type { Editor } from '../window/editor';
import { LockedEditor } from './LockedEditor';

const NOTHING = { commands: [] };

type EditingProps = { editor: Editor; layout: ChatLayout };

export const Editing = ({ editor, layout }: EditingProps) => {
  const hex = useHex();
  const store = useChatStore();
  const draftKey = useChat(draftKeyOf);
  const text = useChat((state) => state.drafts[draftKey] ?? '');
  const leave = () => store.getState().edit();

  return (
    <>
      <text fg={hex.primary} paddingX={1} flexShrink={0} wrapMode="word">
        {`${icons.pencil}  ${editor.label}`}
        <span fg={hex.muted}>{`  ${editor.tip}`}</span>
      </text>
      {editor.locked ? (
        <LockedEditor text={text} onLeave={leave} />
      ) : (
        <Composer
          draftKey={draftKey}
          placeholder={editor.placeholder}
          parts={[]}
          sources={NOTHING}
          blank={editor.blank}
          width={layout.columnWidth}
          tall={layout.tall}
          onSend={(written) => {
            const saved = editor.save(written);

            if (saved) leave();

            return saved;
          }}
          onLeave={leave}
          onUp={() => store.getState().focus('transcript')}
        />
      )}
    </>
  );
};

import { MAX_CHAT_TITLE } from '@visor/shared/chats';
import type { Ticket } from '@visor/shared/types';
import { errorText } from '@visor/ui/api';
import { Input } from '@visor/ui/controls';
import { ErrorNotice } from '@visor/ui/ErrorNotice';
import { type FC, type RefObject, useState } from 'react';
import { Dialog, Popover, TextField } from 'react-aria-components';

import { useRenameChat } from './hooks';
import './assets/rename-chat.css';

type RenameChatFieldProps = { chat: Ticket; onClose: () => void };

const RenameChatField: FC<RenameChatFieldProps> = ({ chat, onClose }) => {
  const rename = useRenameChat(chat.key);
  const [title, setTitle] = useState(chat.summary);

  const save = () => {
    const next = title.trim();

    if (!next || next === chat.summary) {
      onClose();

      return;
    }

    rename.mutate(next, { onSuccess: onClose });
  };

  return (
    <>
      <TextField
        aria-label="Chat name"
        value={title}
        onChange={setTitle}
        maxLength={MAX_CHAT_TITLE}
        isReadOnly={rename.isPending}
        autoFocus
      >
        <Input
          spellCheck={false}
          autoComplete="off"
          onFocus={(event) => event.currentTarget.select()}
          onKeyDown={(event) => {
            if (event.key !== 'Enter') return;

            event.preventDefault();
            save();
          }}
        />
      </TextField>
      {rename.error ? (
        <ErrorNotice>{errorText(rename.error)}</ErrorNotice>
      ) : (
        <div className="rename-chat-hint">Enter to rename, Esc to cancel</div>
      )}
    </>
  );
};

type RenameChatProps = {
  chat: Ticket;
  anchorRef: RefObject<Element | null>;
  isOpen: boolean;
  onOpenChange: (open: boolean) => void;
};

/** A box for the new name right above the title, like the editor's rename box. */
export const RenameChat: FC<RenameChatProps> = ({ chat, anchorRef, isOpen, onOpenChange }) => (
  <Popover
    className="rename-chat-box"
    triggerRef={anchorRef}
    isOpen={isOpen}
    onOpenChange={onOpenChange}
    placement="top start"
    offset={4}
    containerPadding={16}
  >
    <Dialog className="rename-chat-dialog" aria-label="Rename chat">
      <RenameChatField chat={chat} onClose={() => onOpenChange(false)} />
    </Dialog>
  </Popover>
);

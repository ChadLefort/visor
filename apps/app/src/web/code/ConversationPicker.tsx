import { Button } from '@visor/ui/controls';
import { Check, ChevronDown, MessageSquarePlus } from 'lucide-react';
import { type FC, useState } from 'react';
import {
  Dialog,
  DialogTrigger,
  ListBox,
  ListBoxItem,
  Popover,
  type Selection,
} from 'react-aria-components';

import { NEW_SIDE_CHAT } from '~/web/side-chats/side-chat';

import type { Conversation } from './ask-agent';

type Choice = { key: string; summary: string; finished?: boolean };

const NEW_CHOICE: Choice = { key: NEW_SIDE_CHAT, summary: 'New side chat' };

type ConversationPickerProps = {
  choices: Choice[];
  chosen: Choice;
  onChoose: (key: string) => void;
};

/**
 * Looks like every other select, but isn't React Aria's Select, because this is drawn inside
 * CodeMirror's contenteditable. A Select renders its children into a hidden template where it's
 * placed, and the template's patched `firstChild` breaks the walk React makes through a focused
 * contenteditable on every commit, which stops the page updating. A popover renders in the page's
 * body instead, so the ListBox inside it is clear of that.
 */
const ConversationPicker: FC<ConversationPickerProps> = ({ choices, chosen, onChoose }) => {
  // A pick moves its conversation to the top. While the list is open it keeps the order it opened
  // with, since React Aria selects on mouse down and the mouse up would land on another row.
  const [openOrder, setOpenOrder] = useState<string[]>();

  const placeOf = ({ key }: Choice) => {
    const place = openOrder?.indexOf(key) ?? -1;

    return place === -1 ? Infinity : place;
  };

  const shown = openOrder ? choices.toSorted((a, b) => placeOf(a) - placeOf(b)) : choices;

  return (
    <DialogTrigger
      onOpenChange={(isOpen) => setOpenOrder(isOpen ? choices.map(({ key }) => key) : undefined)}
    >
      <span className="field conversation-select">
        <Button className="select-trigger" aria-label={`Send to ${chosen.summary}. Choose another`}>
          <span className="react-aria-SelectValue">{chosen.summary}</span>
          <ChevronDown size={16} aria-hidden="true" />
        </Button>
      </span>
      <Popover className="popover" placement="top end">
        <Dialog aria-label="Where to send it" className="conversation-picker">
          {({ close }) => (
            <ListBox
              aria-label="Conversations"
              autoFocus
              items={shown}
              selectionMode="single"
              disallowEmptySelection
              selectedKeys={[chosen.key]}
              onSelectionChange={(selection: Selection) => {
                if (selection === 'all') return;

                const [key] = selection;

                if (typeof key === 'string') onChoose(key);
              }}
            >
              {({ key, summary, finished }) => (
                <ListBoxItem id={key} textValue={summary} onPress={close}>
                  {({ isSelected }) => (
                    <>
                      {key === NEW_SIDE_CHAT && <MessageSquarePlus size={16} aria-hidden="true" />}
                      <span className="conversation-picker-name">{summary}</span>
                      {finished && <small>Finished</small>}
                      {isSelected && <Check size={16} aria-hidden="true" />}
                    </>
                  )}
                </ListBoxItem>
              )}
            </ListBox>
          )}
        </Dialog>
      </Popover>
    </DialogTrigger>
  );
};

type SendTargetProps = {
  conversations: Conversation[];
  /** A conversation's key, or `NEW_SIDE_CHAT`. */
  chosen: string;
  onChoose: (key: string) => void;
};

/**
 * Where a comment's Send now goes, in a file or a pull request's diff: a conversation it could be
 * about, or a new side chat.
 */
export const SendTarget: FC<SendTargetProps> = ({ conversations, chosen, onChoose }) => {
  const choices: Choice[] = [
    ...conversations.map(({ key, summary, status }) => ({
      key,
      summary,
      finished: status === 'completed',
    })),
    NEW_CHOICE,
  ];

  const target = choices.find(({ key }) => key === chosen) ?? NEW_CHOICE;

  return (
    <>
      <span>Send to</span>
      {conversations.length ? (
        <ConversationPicker choices={choices} chosen={target} onChoose={onChoose} />
      ) : (
        <strong title={target.summary}>{target.summary}</strong>
      )}
    </>
  );
};

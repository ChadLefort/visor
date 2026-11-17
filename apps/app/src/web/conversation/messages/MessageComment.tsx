import { useContextMenu } from '@visor/ui/context-menu/ContextMenu';
import { Button } from '@visor/ui/controls';
import { copyText } from '@visor/ui/useCopy';
import { Copy, MessageSquarePlus } from 'lucide-react';
import { type FC, type ReactNode, type RefObject, useEffect, useRef, useState } from 'react';

import { useComposerHandle } from '../ComposerContext';
import { watchSelection } from './selection-watch';
import '../assets/comment.css';

const selectedText = (element: HTMLElement) => {
  const selection = window.getSelection();

  if (!selection || selection.isCollapsed || selection.rangeCount !== 1) return undefined;

  const range = selection.getRangeAt(0);

  if (!element.contains(range.startContainer) || !element.contains(range.endContainer))
    return undefined;

  return selection.toString().trim() || undefined;
};

type Picked = { text: string; x: number; y: number };

// Where text selected with a finger sits in the element, if it's there.
const pickedIn = (element: HTMLElement): Picked | undefined => {
  const text = selectedText(element);
  const rect = text ? window.getSelection()?.getRangeAt(0).getBoundingClientRect() : undefined;

  if (!text || !rect) return undefined;

  const x = Math.min(Math.max(rect.left + rect.width / 2, 80), window.innerWidth - 80);

  return { text, x, y: rect.bottom };
};

// Where text selected with a finger sits, once the handles stop moving.
const useTouchSelection = (element: RefObject<HTMLDivElement | null>) => {
  const [picked, setPicked] = useState<Picked>();

  useEffect(() => {
    if (!window.matchMedia('(pointer: coarse)').matches) return;

    return watchSelection(() => setPicked(element.current ? pickedIn(element.current) : undefined));
  }, [element]);

  return [picked, setPicked] as const;
};

type MessageCommentProps = { children: ReactNode };

// Right-click selected message text to quote it in the composer. Phones have no right-click, so a
// Comment button shows under text selected there, below iOS's own Copy bar.
export const MessageComment: FC<MessageCommentProps> = ({ children }) => {
  const quote = useComposerHandle();
  const openMenu = useContextMenu();
  const element = useRef<HTMLDivElement>(null);
  const [picked, setPicked] = useTouchSelection(element);

  if (!quote || !openMenu) return children;

  return (
    <div
      ref={element}
      onContextMenu={(event) => {
        const text = selectedText(event.currentTarget);

        if (!text) return;

        openMenu(event, [
          [
            {
              id: 'comment',
              label: 'Comment',
              icon: MessageSquarePlus,
              onAction: () => quote.select(text),
            },
            {
              id: 'copy',
              label: 'Copy',
              icon: Copy,
              shortcut: '⌘C',
              onAction: () => void copyText(text),
            },
          ],
        ]);
      }}
    >
      {children}
      {picked && (
        <Button
          className="button selection-comment"
          style={{ left: picked.x, top: picked.y + 28 }}
          onPress={() => {
            quote.select(picked.text);
            window.getSelection()?.removeAllRanges();
            setPicked(undefined);
          }}
        >
          <MessageSquarePlus size={16} />
          Comment
        </Button>
      )}
    </div>
  );
};

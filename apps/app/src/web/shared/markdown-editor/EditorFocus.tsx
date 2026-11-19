import { IconButton } from '@visor/ui/controls';
import { glide } from '@visor/ui/disclosure-motion';
import { Maximize2, Minimize2 } from 'lucide-react';
import {
  type FC,
  type KeyboardEvent,
  type ReactNode,
  type RefObject,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import { useIsSSR } from 'react-aria';
import { Dialog, Modal, ModalOverlay } from 'react-aria-components';
import { createPortal } from 'react-dom';

import { type EditorSave, onSaveKey } from './editor-save';

const SCROLLERS = '.cm-scroller, .markdown-editor-preview';

type Scrolls = [Element, number][];

// The editor's own element, which moves between its place in the page and focus mode's layer. React
// renders the editor into it wherever it is, so nothing remounts: the text, its undo, the cursor, Vim
// and the tab showing all come along.
const createHost = () => {
  const host = document.createElement('div');

  host.className = 'markdown-editor-host';

  return host;
};

// Whether the editor fills the window, and what it needs to go there and back in one piece.
const useEditorFocus = () => {
  const [open, setOpen] = useState(false);
  // How tall the editor stood in its place, held there while it's away so the page doesn't move.
  const [held, setHeld] = useState<number>();
  const [host] = useState(() => (typeof document === 'undefined' ? undefined : createHost()));
  // Where the text and the preview were scrolled, read before the move, since a moved or detached
  // element forgets.
  const scrolls = useRef<Scrolls>([]);
  // Where the editor stood before the move, for it to grow from or shrink back from.
  const from = useRef<DOMRect>(undefined);

  const toggle = (next: boolean) => {
    if (!host || next === open) return;

    scrolls.current = [...host.querySelectorAll(SCROLLERS)].map((it) => [it, it.scrollTop]);
    from.current = host.querySelector('.markdown-editor')?.getBoundingClientRect();

    if (next) setHeld(host.querySelector('.markdown-editor')?.getBoundingClientRect().height);

    setOpen(next);
  };

  return { open, held, host, scrolls, from, toggle };
};

export type EditorFocus = ReturnType<typeof useEditorFocus>;

/**
 * Esc leaves focus mode, unless the editor used it first: Vim's insert mode, a half-typed command
 * or the people list. So with Vim, Esc goes to normal mode and a second Esc leaves, as it closes a
 * dialog around the editor. It never reaches the host, like a dialog that would close as well.
 */
const onFocusEscape = (event: KeyboardEvent, focus: EditorFocus, editorKeeps: boolean) => {
  if (!focus.open || event.key !== 'Escape') return;

  event.stopPropagation();

  if (editorKeeps || event.nativeEvent.defaultPrevented) return;

  event.preventDefault();
  focus.toggle(false);
};

const restoreScrolls = (scrolls: Scrolls) => {
  for (const [element, top] of scrolls) element.scrollTop = top;
};

const focusButton = (host: HTMLElement) =>
  host.querySelector<HTMLElement>('.markdown-editor-focus')?.focus({ preventScroll: true });

// Puts the editor where it belongs now, keeping its scroll and the focus inside it.
const useMove = (
  focus: EditorFocus,
  place: RefObject<HTMLDivElement | null>,
  layer: RefObject<HTMLDivElement | null>,
) => {
  const { open, host, scrolls, from } = focus;

  useLayoutEffect(() => {
    const target = open ? layer.current : place.current;

    if (!host || !target || host.parentElement === target) return;

    // The first placement, as the editor mounts, leaves focus where the page put it.
    const placed = Boolean(host.parentElement);
    const active = host.ownerDocument.activeElement;

    target.append(host);

    if (!placed) return;

    restoreScrolls(scrolls.current);
    glide(host.querySelector('.markdown-editor'), from.current);

    // Moving the focused element blurs it. Going in, focus stays where it was, the button or the
    // text; coming back, it lands on the button that brought the editor here.
    if (open && active instanceof HTMLElement && host.contains(active))
      active.focus({ preventScroll: true });
    else focusButton(host);
  }, [open, host, scrolls, from, place, layer]);
};

type EditorFocusFrameProps = {
  focus: EditorFocus;
  /** Names the layer, as the field's label does. */
  label: string;
  children: ReactNode;
};

// The editor in its place, and the layer it fills in focus mode: a dialog over the whole window,
// above any dialog the editor is in, that keeps focus inside and the rest of the app inert.
const EditorFocusFrame: FC<EditorFocusFrameProps> = ({ focus, label, children }) => {
  const place = useRef<HTMLDivElement>(null);
  const layer = useRef<HTMLDivElement>(null);
  // The server, and the first render in the page it drew, keep the editor where it is.
  const inPlace = useIsSSR();

  useMove(focus, place, layer);

  if (inPlace || !focus.host) return children;

  const away = focus.open && focus.held !== undefined;

  return (
    <>
      <div
        ref={place}
        className="markdown-editor-place"
        data-away={away || undefined}
        style={away ? { height: focus.held } : undefined}
      />
      {createPortal(children, focus.host)}
      <ModalOverlay
        className="markdown-focus-overlay dialog-overlay"
        isOpen={focus.open}
        onOpenChange={focus.toggle}
      >
        <Modal className="markdown-focus">
          <Dialog className="markdown-focus-dialog" aria-label={label}>
            <div ref={layer} className="markdown-focus-place" />
          </Dialog>
        </Modal>
      </ModalOverlay>
    </>
  );
};

type EditorShellProps = {
  label: string;
  save: EditorSave | undefined;
  /** False leaves focus mode out. */
  focusMode: boolean;
  /** Whether the editor itself uses this Esc, asked before Vim or the people list takes it. */
  keepsEscape: (event: KeyboardEvent) => boolean;
  children: (focus: EditorFocus | undefined) => ReactNode;
};

/** Around the editor: the save key, and focus mode with its Esc, unless the host left it out. */
export const EditorShell: FC<EditorShellProps> = ({
  label,
  save,
  focusMode,
  keepsEscape,
  children,
}) => {
  const focus = useEditorFocus();
  const kept = useRef(false);

  const keys = (
    // oxlint-disable-next-line react-doctor/no-static-element-interactions -- The save key and focus mode's Esc for the controls and text inside; the div takes no focus itself.
    <div
      className="markdown-editor-keys"
      onKeyDownCapture={(event) => {
        kept.current = keepsEscape(event);
        onSaveKey(event, { save, focused: focus.open });
      }}
      onKeyDown={(event) => onFocusEscape(event, focus, kept.current)}
    >
      {children(focusMode ? focus : undefined)}
    </div>
  );

  if (!focusMode) return keys;

  return (
    <EditorFocusFrame focus={focus} label={label}>
      {keys}
    </EditorFocusFrame>
  );
};

/** Focus mode's switch, beside Write and Preview. */
export const FocusToggle: FC<{ focus: EditorFocus }> = ({ focus }) => (
  <IconButton
    className="markdown-editor-focus"
    label={focus.open ? 'Exit focus' : 'Focus'}
    aria-pressed={focus.open}
    onPress={() => focus.toggle(!focus.open)}
  >
    {focus.open ? <Minimize2 size={16} /> : <Maximize2 size={16} />}
  </IconButton>
);

import { matchesAction } from '@visor/ui/keys/keymap';
import { isEditable } from '@visor/ui/vim/keys';

import { PEEK } from './subject';

const REST = 400;
const STEP = 140;
const GRACE = 260;

const PRESSABLE = 'button, input, a[href]';

export type Peek = { subject: string; top: number; left: number; held: boolean };

type Watched = {
  sidebar: HTMLElement;
  card: () => HTMLElement | null;
  show: (peek?: Peek) => void;
};

type Opener = ReturnType<typeof createOpener>;

const createOpener = ({ sidebar, card, show }: Watched) => {
  let open: { row: HTMLElement; held: boolean; from?: HTMLElement } | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;

  const cancel = () => clearTimeout(timer);

  const after = (delay: number, act: () => void) => {
    cancel();
    timer = setTimeout(act, delay);
  };

  const inCard = (target: EventTarget | null) =>
    target instanceof Node && Boolean(card()?.contains(target));

  const close = () => {
    cancel();

    if (!open) return;

    const { from } = open;

    open = undefined;

    if (from && (inCard(document.activeElement) || document.activeElement === document.body)) {
      from.focus();
    }

    show();
  };

  const openAt = (row: HTMLElement, held: boolean) => {
    const subject = row.getAttribute(PEEK);

    if (!subject || !row.isConnected) return;

    cancel();
    open = { row, held };
    show({
      subject,
      held,
      top: row.getBoundingClientRect().top,
      left: sidebar.getBoundingClientRect().right,
    });
  };

  return {
    after,
    cancel,
    close,
    openAt,
    current: () => open,
    inCard,
    entered: (from: EventTarget | null) => {
      if (open && !inCard(from)) open.from = from instanceof HTMLElement ? from : open.row;
    },
    rowAt: (target: EventTarget | null) =>
      (target instanceof Element &&
        sidebar.contains(target) &&
        target.closest<HTMLElement>(`[${PEEK}]`)) ||
      undefined,
    enterCard: () => {
      const first = card()?.querySelector<HTMLElement>(PRESSABLE);

      first?.focus();

      return Boolean(first);
    },
  };
};

const pointer = ({ after, cancel, close, openAt, current, inCard, rowAt }: Opener) => {
  let over: HTMLElement | 'card' | undefined;

  return (target: EventTarget | null) => {
    const row = rowAt(target);
    const next = inCard(target) ? 'card' : row?.hasAttribute('aria-current') ? undefined : row;

    if (next === over) return;

    over = next;

    const open = current();

    if (open?.held || inCard(document.activeElement)) return;

    if (!next) after(open ? GRACE : 0, close);
    else if (next === 'card' || next === open?.row) cancel();
    else after(open ? STEP : REST, () => openAt(next, false));
  };
};

const keyboard =
  ({ close, openAt, current, rowAt, enterCard }: Opener, vim: boolean) =>
  (event: KeyboardEvent) => {
    const { target, key } = event;
    const open = current();
    const row = isEditable(target) ? undefined : rowAt(target);

    const toggles = () =>
      vim
        ? matchesAction(event, 'nav.peek')
        : key === ' ' && target instanceof Element && !target.closest('button');

    const claim = () => {
      event.preventDefault();
      event.stopPropagation();
    };

    if (open && key === 'Escape') {
      claim();
      close();
    } else if (open?.held && row && key === 'Tab' && !event.shiftKey) {
      if (enterCard()) claim();
    } else if (open && row && key === 'Enter') close();
    else if (row && toggles()) {
      claim();

      if (open) close();
      else openAt(row, true);
    }
  };

const follower =
  ({ close, openAt, current, inCard, entered, rowAt }: Opener) =>
  ({ target, relatedTarget }: FocusEvent) => {
    const open = current();

    if (inCard(target)) entered(relatedTarget);

    if (!open?.held || inCard(target)) return;

    const row = rowAt(target);

    if (!row) close();
    else if (row !== open.row) openAt(row, true);
  };

export const watchRows = ({ vim, ...watched }: Watched & { vim: boolean }) => {
  const watching = new AbortController();
  const capture = { capture: true, signal: watching.signal };
  const opener = createOpener(watched);
  const point = pointer(opener);
  const follow = follower(opener);

  const outside = ({ target }: Event) => {
    if (!opener.inCard(target)) opener.close();
  };

  document.addEventListener(
    'pointerover',
    ({ pointerType, buttons, target }) => {
      if (pointerType === 'mouse' && !buttons) point(target);
    },
    capture,
  );
  document.documentElement.addEventListener('pointerleave', () => point(null), capture);
  document.addEventListener('pointerdown', outside, capture);
  document.addEventListener('wheel', outside, { ...capture, passive: true });
  document.addEventListener('keydown', keyboard(opener, vim), capture);
  document.addEventListener('focusin', follow, capture);

  return {
    close: opener.close,
    stop: () => {
      watching.abort();
      opener.close();
    },
  };
};

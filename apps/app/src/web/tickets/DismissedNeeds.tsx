import type { NeedsYouItem } from '@visor/shared/needs-you';
import { isTimely } from '@visor/shared/needs-you-calendar';
import { dismissKey, muteKey, type NeedDismissal } from '@visor/shared/needs-you-dismissals';
import { useContextMenu } from '@visor/ui/context-menu/ContextMenu';
import { Button } from '@visor/ui/controls';
import { toggleSection } from '@visor/ui/disclosure-motion';
import { VIM_ATTRIBUTE as VIM } from '@visor/ui/vim/dom';
import { Undo2 } from 'lucide-react';
import { type FC, useEffect, useId, useRef, useState } from 'react';
import { GridList, GridListItem } from 'react-aria-components';

import { ConversationRowContent } from '@/web/conversation-list/ConversationRowContent';
import { mutateWithRetry } from '@/web/shared/mutate-with-retry';

import { dismissalText, useWriteDismissals } from './need-dismissals';
import { NeedKindIcon } from './NeedIcon';

// A calendar row's action, like In 10 min, was only true when it was dismissed.
const lead = (dismissal: NeedDismissal) =>
  isTimely(dismissal) ? dismissal.label : dismissal.action;

/** `waiting` once focus went to the heading while the restored row was still on its way. */
type Restoring = { key: string; index: number; waiting?: boolean };

const heading = (grid: string) =>
  document.querySelector<HTMLElement>(`[aria-controls="${CSS.escape(grid)}"]`);

// Nothing holds focus, or the heading holds it while the restored row is on its way.
const focusFree = (gone: Restoring, grid: string) => {
  const active = document.activeElement;

  return !active || active === document.body || (gone.waiting === true && active === heading(grid));
};

/**
 * A restored entry leaves the list, taking focus with it. Focus goes on to the dismissed row now in
 * its place, else the one before, else the restored row. A restored row can come with the server's
 * next answer, after the list is gone, so until then focus waits on Needs you's heading.
 */
const useKeepFocus = (dismissed: NeedDismissal[], handoffs: NeedsYouItem[], grid: string) => {
  const list = useRef<HTMLDivElement>(null);
  const restoring = useRef<Restoring>(undefined);
  const keys = dismissed.map(({ key }) => key).join('\n');

  useEffect(() => {
    const gone = restoring.current;

    if (!gone || keys.split('\n').includes(gone.key)) return;

    const restored = handoffs.find(
      (item) => dismissKey(item) === gone.key || muteKey(item) === gone.key,
    );

    // Still on its way, with focus already on the heading.
    if (!restored && gone.waiting) return;

    restoring.current = restored || keys ? undefined : { ...gone, waiting: true };

    // React Aria lays a list's new row out a frame after its data arrives. A render before then
    // reruns this effect, so the frame isn't cancelled with it.
    requestAnimationFrame(() => {
      if (!focusFree(gone, grid)) return;

      const rows = list.current?.querySelectorAll<HTMLElement>('[role="row"]');

      const row =
        restored &&
        document.querySelector<HTMLElement>(
          `#${CSS.escape(grid)} [data-key="${CSS.escape(restored.id)}"]`,
        );

      const next = rows?.[gone.index] ?? rows?.[gone.index - 1] ?? row ?? heading(grid);

      next?.focus();
    });
  }, [keys, handoffs, grid]);

  return {
    list,
    restoring: (gone: Restoring) => {
      restoring.current = gone;
    },
  };
};

type DismissedNeedProps = {
  dismissal: NeedDismissal;
  /** The id of the line saying how a row is restored, which every row points to. */
  restoreHint: string;
  onRestore: () => void;
};

// Laid out as Needs you's own rows are, muted, with how long it's hidden where the reason goes.
const DismissedNeed: FC<DismissedNeedProps> = ({ dismissal, restoreHint, onRestore }) => {
  const openMenu = useContextMenu();
  const { kind, label, title, subject } = dismissal;
  const when = dismissalText(dismissal);

  return (
    <GridListItem
      id={dismissal.key}
      textValue={`${lead(dismissal)}, ${title}`}
      aria-label={`${lead(dismissal)} ${title}, ${when}`}
      // React Aria's row leaves out aria-describedby, so it goes on the element itself.
      ref={(row) => row?.setAttribute('aria-describedby', restoreHint)}
      className="ticket-item needs-you-item dismissed-need"
      {...{ [VIM.item]: true }}
      data-context-menu
      onContextMenu={(event) =>
        openMenu?.(event, [[{ id: 'restore', label: 'Restore', icon: Undo2, onAction: onRestore }]])
      }
    >
      <ConversationRowContent
        header={
          <>
            {!isTimely({ kind }) && <span className="mono">{label}</span>}
            <span className="ticket-item-marks">
              <NeedKindIcon
                kind={kind}
                source={kind === 'event' ? subject.split(':')[1] : undefined}
                className="needs-you-mark"
              />
            </span>
          </>
        }
        summary={
          <>
            <span className="needs-you-action">{lead(dismissal)}</span> {title}
          </>
        }
        title={when}
        detailClassName="needs-you-reason"
        detail={when}
      />
    </GridListItem>
  );
};

type DismissedNeedsProps = {
  dismissed: NeedDismissal[];
  /** Needs you's rows, to find a restored one. */
  handoffs: NeedsYouItem[];
  /** The id of Needs you's list, whose heading controls it. */
  grid: string;
};

/** Show dismissed, under Needs you: what's hidden and for how long. A row's action restores it. */
export const DismissedNeeds: FC<DismissedNeedsProps> = ({ dismissed, handoffs, grid }) => {
  const [open, setOpen] = useState(false);
  const write = useWriteDismissals();
  const listId = useId();
  const restoreHint = useId();
  const { list, restoring } = useKeepFocus(dismissed, handoffs, grid);

  if (!dismissed.length) return null;

  const restore = (key: string) => {
    if (write.isPending) return;

    const index = dismissed.findIndex((dismissal) => dismissal.key === key);

    restoring({ key, index });
    mutateWithRetry(
      write.mutate,
      { remove: [key] },
      `Couldn't restore ${dismissed[index]?.title ?? 'it'} to Needs you`,
    );
  };

  return (
    <>
      <Button
        className="button button-quiet priority-more"
        aria-controls={listId}
        aria-expanded={open}
        onPress={() => toggleSection(() => document.getElementById(listId), open, setOpen)}
        {...{ [VIM.stop]: true }}
      >
        {open ? 'Hide dismissed' : `Show dismissed (${dismissed.length})`}
      </Button>
      {open && (
        <span id={restoreHint} hidden>
          Press Enter to restore it to Needs you.
        </span>
      )}
      {open && (
        <GridList
          ref={list}
          id={listId}
          className="ticket-list priority-list dismissed-needs"
          aria-label="Dismissed"
          onAction={(key) => restore(String(key))}
          // Letters are keys elsewhere, Vim's motions among them, as in Needs you's own list.
          disallowTypeAhead
        >
          {dismissed.map((dismissal) => (
            <DismissedNeed
              key={dismissal.key}
              dismissal={dismissal}
              restoreHint={restoreHint}
              onRestore={() => restore(dismissal.key)}
            />
          ))}
        </GridList>
      )}
    </>
  );
};

import { bulkOffers } from '@visor/shared/chats/bulk-actions';
import type { Picked } from '@visor/shared/chats/bulk-actions';
import type { ContextMenuSections } from '@visor/ui/context-menu/ContextMenu';
import {
  AlarmClock,
  AlarmClockOff,
  Archive,
  ArchiveRestore,
  CircleCheck,
  Copy,
  Link2,
  Pin,
  PinOff,
  Trash2,
} from 'lucide-react';

type BulkActions = {
  setPinned: (pinned: boolean) => void;
  snooze: () => void;
  unsnooze: () => void;
  markDone: () => void;
  setArchived: (archived: boolean) => void;
  copyKeys: () => void;
  copyLinks: () => void;
  remove: () => void;
  pending: boolean;
};

export const bulkMenuSections = (
  items: readonly Picked[],
  actions: BulkActions,
): ContextMenuSections => {
  const { pin, snooze, finish, archive, copyKeys, copyLinks, remove } = bulkOffers(items);

  return [
    [
      {
        id: 'pin',
        label: pin.label,
        icon: pin.to ? Pin : PinOff,
        onAction: () => actions.setPinned(pin.to),
      },
      {
        id: snooze.to ? 'snooze' : 'unsnooze',
        label: snooze.label,
        icon: snooze.to ? AlarmClock : AlarmClockOff,
        isDisabled: actions.pending,
        onAction: snooze.to ? actions.snooze : actions.unsnooze,
      },
      finish && {
        id: 'mark-done',
        label: finish.label,
        icon: CircleCheck,
        isDisabled: actions.pending,
        onAction: actions.markDone,
      },
      {
        id: archive.to ? 'archive' : 'unarchive',
        label: archive.label,
        icon: archive.to ? Archive : ArchiveRestore,
        isDisabled: actions.pending,
        onAction: () => actions.setArchived(archive.to),
      },
    ],
    [
      copyKeys && {
        id: 'copy-keys',
        label: copyKeys.label,
        icon: Copy,
        onAction: actions.copyKeys,
      },
      copyLinks && {
        id: 'copy-links',
        label: copyLinks.label,
        icon: Link2,
        onAction: actions.copyLinks,
      },
    ],
    [
      {
        id: 'remove',
        label: remove.label,
        icon: Trash2,
        tone: 'danger',
        onAction: actions.remove,
      },
    ],
  ];
};

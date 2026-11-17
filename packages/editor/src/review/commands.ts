import type { Command } from '@visor/ui/commands/registry';
import { ArrowDown, ArrowUp, Check, CheckCheck, Undo2, X } from 'lucide-react';

import type { FileEditorStatus, FileSession } from '../file-editor/session';
import { cursorPlace } from '../file-editor/status';
import { changeAt } from '../git/changes';
import { walkChanges } from '../git/commands';
import {
  ACCEPT_ALL_REVIEW,
  ACCEPT_REVIEW,
  NEXT_REVIEW,
  PREVIOUS_REVIEW,
  REJECT_ALL_REVIEW,
  REJECT_REVIEW,
} from '../tab-commands';
import { acceptAll, acceptChange, rejectAll, rejectChange } from './actions';
import { regionChange, reviewOf } from './field';

const shownChanges = ({ state }: NonNullable<FileSession['view']>) =>
  reviewOf(state).regions.map((region) => regionChange(state.doc, region));

/** Moves to the next or previous difference, going round the file. */
export const walkReview = (session: FileSession, direction: 'next' | 'previous') => {
  const { view } = session;

  if (view) walkChanges(session, view, shownChanges(view), direction);
};

// The difference the cursor's on, or nothing having said so.
const regionHere = (session: FileSession) => {
  const { view } = session;

  if (!view) return undefined;

  const changes = shownChanges(view);
  const change = changeAt(changes, cursorPlace(view.state).line);

  if (!change) session.announce('No change on this line');

  return change && reviewOf(view.state).regions[changes.indexOf(change)];
};

const onCursor = (session: FileSession, run: (session: FileSession, id: string) => void) => () => {
  const region = regionHere(session);

  if (region) run(session, region.id);
};

const LABELS = {
  review: {
    accept: 'Accept this change',
    reject: 'Reject this change',
    acceptAll: 'Accept all changes',
    rejectAll: 'Reject all changes',
  },
  compare: {
    accept: 'Keep mine here',
    reject: 'Take the disk’s here',
    acceptAll: 'Keep mine for all',
    rejectAll: 'Take the disk’s for all',
  },
};

const rejecting = (session: FileSession, label: typeof LABELS.review): Command[] => [
  {
    id: REJECT_REVIEW,
    leader: 'leader.reject-review' as const,
    label: label.reject,
    icon: X,
    run: onCursor(session, rejectChange),
  },
  {
    id: REJECT_ALL_REVIEW,
    leader: 'leader.reject-all-review' as const,
    label: label.rejectAll,
    icon: Undo2,
    run: () => rejectAll(session),
  },
];

/** What can be done about the differences showing, from Space, `]r` or the palette. */
export const reviewCommands = (
  session: FileSession,
  { review, gone }: Pick<FileEditorStatus, 'review' | 'gone'>,
): Command[] => {
  if (!review) return [];

  const label = LABELS[review.mode];

  return [
    {
      id: NEXT_REVIEW,
      label: 'Next change to review',
      icon: ArrowDown,
      run: () => walkReview(session, 'next'),
    },
    {
      id: PREVIOUS_REVIEW,
      label: 'Previous change to review',
      icon: ArrowUp,
      run: () => walkReview(session, 'previous'),
    },
    {
      id: ACCEPT_REVIEW,
      leader: 'leader.accept-review' as const,
      label: label.accept,
      icon: Check,
      run: onCursor(session, acceptChange),
    },
    {
      id: ACCEPT_ALL_REVIEW,
      leader: 'leader.accept-all-review' as const,
      label: label.acceptAll,
      icon: CheckCheck,
      run: () => acceptAll(session),
    },
    ...(session.readOnly || gone ? [] : rejecting(session, label)),
  ];
};

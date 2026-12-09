import { isolateHistory } from '@codemirror/commands';
import { Text, Transaction } from '@codemirror/state';
import type { EditorView } from '@codemirror/view';
import { ApiError, errorText } from '@visor/ui/api';
import { runCommand } from '@visor/ui/commands/registry';

import { readDraft } from '../file-editor/drafts';
import {
  CHANGED_ENDINGS,
  documentOf,
  fileRemoved,
  followDisk,
  reloadFile,
  revisionToSaveOver,
  showingSession,
  takeDiskVersion,
} from '../file-editor/session';
import type { FileSession, TextFile } from '../file-editor/session';
import { fromDisk } from '../file-editor/setup';
import type { GitChange } from '../git/changes';
import { refreshHead } from '../git/markers';
import { saveCodeFile } from '../queries';
import { CLOSE_TAB } from '../tab-commands';
import { forgetBaseline, readBaseline, writeBaseline } from './baselines';
import { acceptedLines, rejectedLines, reviewChanges } from './changes';
import type { ReviewChange } from './changes';
import {
  baselineOf,
  dropRegions,
  regionChange,
  revertedChanges,
  reviewOf,
  setBaseline,
  setReview,
} from './field';
import type { ReviewRegion } from './field';

const remember = (session: FileSession, view: EditorView) =>
  void writeBaseline(session.key, baselineOf(view.state, session.saved).toString());

const diskChanges = (session: FileSession, view: EditorView) => {
  const saved = session.saved.toJSON();
  const looked = baselineOf(view.state, session.saved).toJSON();

  return { saved, looked, changes: reviewChanges(looked, saved) };
};

const finishCompare = (session: FileSession, view: EditorView, disk: TextFile) => {
  session.comparing = undefined;
  takeDiskVersion(session, disk);
  view.dispatch({ effects: setReview.of({ changes: [] }) });
  remember(session, view);
  refreshHead(view);

  const dirty = !view.state.doc.eq(session.saved);

  session.twin?.publish({ changedOnDisk: false, dirty });
  session.publish({
    changedOnDisk: false,
    dirty,
    message: dirty ? 'Merged. Save to keep it' : 'Same as the disk now',
  });
};

const showCompare = (session: FileSession, view: EditorView, disk: TextFile) => {
  const { doc } = view.state;
  const changes = reviewChanges(documentOf(disk.text).toJSON(), doc.toJSON());

  session.comparing = disk;

  if (!changes.length) {
    finishCompare(session, view, disk);

    return;
  }

  view.dispatch({
    effects: setReview.of({ mode: 'compare', baseline: reviewOf(view.state).baseline, changes }),
  });
};

export const startCompare = async (session: FileSession) => {
  const { view } = session;

  if (!view) return;

  try {
    const disk = await session.files.read(session.path);

    if (!('text' in disk)) session.publish({ error: disk.unavailable });
    else if (session.view === view) showCompare(session, view, disk);
  } catch (error) {
    session.publish({ error: errorText(error) });
  }
};

export const stopCompare = (session: FileSession) => {
  const { view } = session;

  session.comparing = undefined;
  view?.dispatch({
    effects: setReview.of({ baseline: reviewOf(view.state).baseline, changes: [] }),
  });
};

const settleCompare = (session: FileSession, view: EditorView) => {
  if (session.comparing && !reviewOf(view.state).regions.length) {
    finishCompare(session, view, session.comparing);
  }
};

const takeFromDisk = (session: FileSession, view: EditorView, regions: readonly ReviewRegion[]) => {
  view.dispatch({
    changes: revertedChanges(view.state.doc, regions),
    effects: dropRegions.of(regions.map(({ id }) => id)),
    annotations: isolateHistory.of('full'),
    userEvent: 'revert',
  });
  settleCompare(session, view);
};

const acceptEverything = (session: FileSession, view: EditorView) => {
  view.dispatch({ effects: setReview.of({ changes: [] }) });
  remember(session, view);
};

const acceptOne = (session: FileSession, view: EditorView, id: string) => {
  const { regions } = reviewOf(view.state);
  const { saved, looked, changes } = diskChanges(session, view);
  const change = changes[regions.findIndex((region) => region.id === id)];

  if (regions.length === 1 || !change) {
    acceptEverything(session, view);

    return;
  }

  view.dispatch({
    effects: [setBaseline.of(Text.of(acceptedLines(looked, saved, change))), dropRegions.of([id])],
  });
  remember(session, view);
};

export const acceptChange = (session: FileSession, id: string) => {
  const { view } = session;

  if (!view) return;

  if (session.comparing) {
    view.dispatch({ effects: dropRegions.of([id]) });
    settleCompare(session, view);
  } else acceptOne(session, view, id);
};

const acceptDeletion = (session: FileSession, view: EditorView) => {
  if (view.state.doc.eq(session.saved)) {
    session.status = { ...session.status, gone: false };
    session.publish({ dirty: false });
  }

  void forgetBaseline(session.key);
  runCommand(CLOSE_TAB);
};

export const acceptAll = (session: FileSession) => {
  const { view, comparing, status } = session;

  if (!view) return;

  if (status.gone) acceptDeletion(session, view);
  else if (comparing) finishCompare(session, view, comparing);
  else acceptEverything(session, view);
};

const sameLines = (doc: Text, { first, last }: GitChange, lines: readonly string[]) =>
  last - first + 1 === lines.length &&
  lines.every((line, index) => doc.line(first + index).text === line);

type Rejecting = {
  before: Text;
  beforeLines: readonly string[];
  regions: readonly ReviewRegion[];
  changes: readonly ReviewChange[];
};

// Unsaved typing stays unsaved, and any change it reached into stays as typed, unlike the file.
// Each change is where it's got to since the write began, which typing may have moved.
const landOnEdits = (
  session: FileSession,
  view: EditorView,
  { regions, changes, beforeLines }: Rejecting,
  written: TextFile,
) => {
  const { doc } = view.state;
  const live = reviewOf(view.state).regions;

  const clear = regions.flatMap((region, index) => {
    const change = changes[index];
    const now = live.find(({ id }) => id === region.id);
    const before = beforeLines.slice(change.first - 1, change.last);

    return now && sameLines(doc, regionChange(doc, now), before) ? [now] : [];
  });

  takeDiskVersion(session, written);
  view.dispatch({
    changes: revertedChanges(doc, clear),
    effects: dropRegions.of(regions.map(({ id }) => id)),
    annotations: [Transaction.addToHistory.of(false), fromDisk.of(true)],
  });
  refreshHead(view);
};

const landRejected = (session: FileSession, rejecting: Rejecting, written: TextFile) => {
  const current = showingSession(session.key);

  if (current?.view) {
    current.status = { ...current.status, gone: false };

    if (current.view.state.doc.eq(rejecting.before)) {
      reloadFile(current, written, reviewOf(current.view.state).by);
    } else landOnEdits(current, current.view, rejecting, written);

    const dirty = !current.view.state.doc.eq(current.saved);

    current.twin?.publish({ dirty });
    current.publish({ saving: false, dirty, message: 'Rejected' });
  }

  if (current !== session) session.publish({ saving: false });

  session.onSaved?.(written);
};

export const refreshFromDisk = async (session: FileSession) => {
  try {
    const latest = await session.files.read(session.path);

    if ('text' in latest) followFile(session, latest);
  } catch (error) {
    if (error instanceof ApiError && error.status < 500) fileRemoved(session);
  }
};

const rejectFailed = async (session: FileSession, failure: unknown) => {
  if (failure instanceof ApiError && failure.status === 409) {
    session.publish({
      saving: false,
      error: 'The file changed again, so that wasn’t rejected. Here’s what’s there now.',
    });
    await refreshFromDisk(session);
  } else session.publish({ saving: false, error: errorText(failure) });
};

// oxlint-disable-next-line visor/comments -- comparing never writes, so mixed endings are safe
// Taking the disk's side while comparing only changes what's shown, unlike rejecting, which writes.
const whyNotRejected = ({ readOnly, mixedEndings, comparing }: FileSession) => {
  if (readOnly) return 'Turn on Edit files in Visor to reject changes';

  return mixedEndings && !comparing ? CHANGED_ENDINGS : undefined;
};

export const rejectable = (session: FileSession) => !whyNotRejected(session);

const writeRejected = async (
  session: FileSession,
  saved: readonly string[],
  rejecting: Rejecting,
) => {
  session.publish({ saving: true, message: undefined, error: undefined });

  try {
    const written = await saveCodeFile({
      folder: session.folder,
      path: session.path,
      text: rejectedLines(saved, rejecting.changes).join(session.crlf ? '\r\n' : '\n'),
      revision: await revisionToSaveOver(session),
      // Back exactly as they were, without a formatter's opinion.
      format: false,
    });

    landRejected(session, rejecting, written);
  } catch (error) {
    await rejectFailed(session, error);
  }
};

// The old lines go back through the save route with its revision check, from what's saved rather
// than what's typed, so neither an agent's newer change nor your unsaved edits get written over.
const rejectOnDisk = (session: FileSession, view: EditorView, ids: readonly string[]) => {
  const why = whyNotRejected(session);

  if (why) {
    session.publish({ error: why });

    return;
  }

  if (session.status.saving) return;

  const wanted = new Set(ids);
  const { regions } = reviewOf(view.state);
  const { saved, changes } = diskChanges(session, view);

  const picked = regions.flatMap((region, index) => {
    const change = changes[index];

    return wanted.has(region.id) && change ? [{ region, change }] : [];
  });

  void writeRejected(session, saved, {
    before: session.saved,
    beforeLines: saved,
    regions: picked.map(({ region }) => region),
    changes: picked.map(({ change }) => change),
  });
};

export const rejectChange = (session: FileSession, id: string) => {
  const { view, comparing } = session;

  if (!view) return;

  if (comparing) {
    takeFromDisk(
      session,
      view,
      reviewOf(view.state).regions.filter((region) => region.id === id),
    );
  } else rejectOnDisk(session, view, [id]);
};

export const rejectAll = (session: FileSession) => {
  const { view, comparing } = session;

  if (!view) return;

  const { regions } = reviewOf(view.state);

  if (comparing) takeFromDisk(session, view, regions);
  else {
    rejectOnDisk(
      session,
      view,
      regions.map(({ id }) => id),
    );
  }
};

export const followFile = (session: FileSession, file: TextFile) => {
  const { view, comparing } = session;

  if (!comparing) followDisk(session, file);
  else if (view && file.revision !== comparing.revision) showCompare(session, view, file);
};

const LOOK_BACK_DELAY_MS = 300;

const lookBack = async (session: FileSession, view: EditorView) => {
  const { revision } = session;
  const text = session.saved.toString();
  const stored = await readBaseline(session.key);

  // Anything that's happened since has its own say, a write that's landed meanwhile included: it
  // records what's been seen itself, which this text would now be older than.
  if (session.view !== view || session.revision !== revision) return;

  if (stored === undefined) void writeBaseline(session.key, text);

  if (
    stored === undefined ||
    stored === text ||
    !view.state.doc.eq(session.saved) ||
    reviewOf(view.state).regions.length
  ) {
    return;
  }

  const baseline = documentOf(stored);

  view.dispatch({
    effects: setReview.of({
      baseline,
      changes: reviewChanges(baseline.toJSON(), session.saved.toJSON()),
    }),
  });
};

export const lookBackOnOpen = (session: FileSession) => {
  const { view } = session;

  // Anything from the first look is about what's cached, so a deleted file checks for itself.
  if (session.status.gone) void refreshFromDisk(session);

  if (!view || readDraft(session.key)) return () => {};

  const timer = setTimeout(() => void lookBack(session, view), LOOK_BACK_DELAY_MS);

  return () => clearTimeout(timer);
};

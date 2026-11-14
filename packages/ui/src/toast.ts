import { UNSTABLE_ToastQueue as ToastQueue } from 'react-aria-components';
import { createStore } from 'zustand';

import { errorText } from './api';

export type ToastKind = 'neutral' | 'success' | 'working' | 'info' | 'warning' | 'error';

/** The one thing a toast offers, like Undo or Try again. Pressing it closes the toast. */
export type ToastAction = { label: string; onPress: () => void };

export type ToastOptions = {
  /** A second line: the reason, or what still holds. Plain text. */
  detail?: string;
  /** A failure whose message becomes the detail, as `errorText` reads it. */
  error?: unknown;
  action?: ToastAction;
  /** Offered as Try again, in place of an action. */
  retry?: () => void;
  /**
   * Names the news, like a dismissal's key, so raising it again while it shows refreshes that toast
   * in place, action and all.
   */
  id?: string;
};

export type ToastView = {
  kind: ToastKind;
  title: string;
  detail?: string;
  action?: ToastAction;
  id?: string;
};

// How long each kind stays; the rest stay until they're closed, or a working one finishes. React
// Aria asks for at least 5 seconds, and the timer waits while the pointer or focus is on a toast.
const TIMEOUTS: Partial<Record<ToastKind, number>> = { neutral: 5000, success: 5000, info: 8000 };

// In another window or tab, nobody is reading the toasts, so their time waits too.
const pageHidden = () => typeof document !== 'undefined' && document.visibilityState === 'hidden';

/** Errors and warnings interrupt a screen reader; the rest wait their turn. */
export const isAssertive = (kind: ToastKind) => kind === 'error' || kind === 'warning';

// A toast's countdown, which runs only while it shows, the page is in view and nothing holds it.
class Countdown {
  private handle: ReturnType<typeof setTimeout> | undefined;
  private started = 0;

  constructor(
    private remaining: number,
    private readonly done: () => void,
  ) {}

  run() {
    if (this.handle !== undefined) return;

    this.started = Date.now();
    this.handle = setTimeout(this.done, this.remaining);
  }

  hold() {
    if (this.handle === undefined) return;

    clearTimeout(this.handle);
    this.handle = undefined;
    this.remaining -= Date.now() - this.started;
  }
}

/** What each open toast says, by key, so a toast can change in place. */
export const toastViews = createStore<Record<string, ToastView>>(() => ({}));

/**
 * React Aria's queue with Visor's timing: each kind's countdown runs while its toast shows, can
 * restart when it changes in place, and holds while the region asks it to, while the page is hidden
 * and while newer toasts push it into the queue.
 */
class AppToastQueue extends ToastQueue<ToastView> {
  private readonly countdowns = new Map<string, Countdown>();
  private held = false;

  constructor() {
    super({ maxVisibleToasts: 3 });

    if (typeof document !== 'undefined')
      document.addEventListener('visibilitychange', () => this.runShown());
  }

  override add(view: ToastView) {
    const key = super.add(view, { onClose: () => this.forget(key) });

    toastViews.setState({ [key]: view });
    this.runShown();

    return key;
  }

  override close(key: string) {
    super.close(key);
    this.runShown();
  }

  override clear() {
    super.clear();

    for (const countdown of this.countdowns.values()) countdown.hold();

    this.countdowns.clear();
    this.held = false;
    toastViews.setState({}, true);
  }

  override pauseAll() {
    this.held = true;
    this.runShown();
  }

  override resumeAll() {
    this.held = false;
    this.runShown();
  }

  /** Changes what an open toast says and restarts its countdown for its new kind. */
  change(key: string, view: ToastView) {
    if (!toastViews.getState()[key]) return false;

    this.countdowns.get(key)?.hold();
    this.countdowns.delete(key);
    toastViews.setState({ [key]: view });
    this.runShown();

    return true;
  }

  private forget(key: string) {
    this.countdowns.get(key)?.hold();
    this.countdowns.delete(key);
    toastViews.setState((views) => {
      const open = { ...views };

      delete open[key];

      return open;
    }, true);
  }

  // Runs the countdown of each toast that shows and holds the rest, or all of them while waiting.
  private runShown() {
    // With nothing showing the region can't hear the pointer leave, so it holds nothing.
    if (this.visibleToasts.length === 0) this.held = false;

    const shown = new Set(this.visibleToasts.map(({ key }) => key));
    const waiting = this.held || pageHidden();

    for (const [key, countdown] of this.countdowns)
      if (waiting || !shown.has(key)) countdown.hold();

    if (waiting) return;

    for (const key of shown) this.countdownFor(key)?.run();
  }

  private countdownFor(key: string) {
    const timeout = TIMEOUTS[toastViews.getState()[key]?.kind ?? 'error'];

    if (!timeout) return;

    const countdown = this.countdowns.get(key) ?? new Countdown(timeout, () => this.close(key));

    this.countdowns.set(key, countdown);

    return countdown;
  }
}

/** The app's one queue, which `Toasts` shows. Raise toasts through `toast`. */
export const toastQueue = new AppToastQueue();

const viewOf = (
  kind: ToastKind,
  title: string,
  { detail, error, action, retry, id }: ToastOptions = {},
): ToastView => ({
  kind,
  title,
  detail: detail ?? (error === undefined ? undefined : errorText(error)),
  action: action ?? (retry && { label: 'Try again', onPress: retry }),
  id,
});

// Plain news that says nothing more than another, like the same failure twice, merges with it. A
// toast with an action never does, since each action belongs to its own row or try, and nor does
// a working one, whose own work turns it into a result.
const merges = (open: ToastView, view: ToastView) =>
  !open.action &&
  !view.action &&
  open.kind !== 'working' &&
  open.id === undefined &&
  open.kind === view.kind &&
  open.title === view.title &&
  open.detail === view.detail;

// The same news again, while it shows, refreshes the toast rather than stacking a copy.
const sameAs = (view: ToastView) =>
  Object.entries(toastViews.getState()).find(([, open]) =>
    view.id === undefined ? merges(open, view) : open.id === view.id,
  )?.[0];

const show = (view: ToastView) => {
  const key = sameAs(view);

  if (key && toastQueue.change(key, view)) return key;

  return toastQueue.add(view);
};

const raise =
  (kind: ToastKind) =>
  (title: string, options?: ToastOptions): string =>
    show(viewOf(kind, title, options));

type PromiseLabels<T> = {
  working: string;
  success: string | ((value: T) => string);
  error: string;
  /** Offered as Try again when the work fails. */
  retry?: () => void;
};

/**
 * Shows `working` until `work` settles, then turns that toast into a success or an error in place.
 * An error closed early still shows, as a new toast.
 */
const promise = <T>(work: Promise<T>, labels: PromiseLabels<T>): string => {
  // Its own toast, never another's: two runs with the same label each end in their own result.
  const key = toastQueue.add(viewOf('working', labels.working));

  work.then(
    (value) => {
      const title = typeof labels.success === 'function' ? labels.success(value) : labels.success;

      toastQueue.change(key, viewOf('success', title));
    },
    (error: unknown) => {
      const failed = viewOf('error', labels.error, { error, retry: labels.retry });

      if (!toastQueue.change(key, failed)) show(failed);
    },
  );

  return key;
};

/**
 * Raises a toast in the app's region and returns its key. The kind sets the icon, how long it stays
 * and how a screen reader hears it.
 */
export const toast = {
  /** Neutral news with no icon, like "Dismissed". */
  show: raise('neutral'),
  success: raise('success'),
  info: raise('info'),
  warning: raise('warning'),
  error: raise('error'),
  promise,
  /** Changes an open toast in place, as `promise` does. */
  update: (key: string, kind: ToastKind, title: string, options?: ToastOptions) =>
    toastQueue.change(key, viewOf(kind, title, options)),
  close: (key: string) => toastQueue.close(key),
};

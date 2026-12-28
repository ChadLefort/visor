import { UNSTABLE_ToastQueue as ToastQueue } from 'react-aria-components';
import { createStore } from 'zustand';

import { errorText } from '../api';

export type ToastKind = 'neutral' | 'success' | 'working' | 'info' | 'warning' | 'error';

export type ToastAction = { label: string; onPress: () => void };

export type ToastLink = { label: string; href: string };

export type ToastOptions = {
  detail?: string;
  error?: unknown;
  action?: ToastAction;
  link?: ToastLink;
  retry?: () => void;
  id?: string;
  stays?: boolean;
};

export type ToastView = {
  kind: ToastKind;
  title: string;
  detail?: string;
  action?: ToastAction;
  link?: ToastLink;
  id?: string;
  stays?: boolean;
};

// React Aria requires at least 5000 ms for auto-dismissing toasts; other kinds stay until closed.
const TIMEOUTS: Partial<Record<ToastKind, number>> = { neutral: 5000, success: 5000, info: 8000 };

const pageHidden = () => typeof document !== 'undefined' && document.visibilityState === 'hidden';

export const isAssertive = (kind: ToastKind) => kind === 'error' || kind === 'warning';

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

export const toastViews = createStore<Record<string, ToastView>>(() => ({}));

class AppToastQueue extends ToastQueue<ToastView> {
  private readonly countdowns = new Map<string, Countdown>();
  private held = false;

  constructor() {
    super({ maxVisibleToasts: 3 });

    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', () => this.runShown());
    }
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

  private runShown() {
    // With nothing showing the region can't hear the pointer leave, so it holds nothing.
    if (this.visibleToasts.length === 0) this.held = false;

    const shown = new Set(this.visibleToasts.map(({ key }) => key));
    const waiting = this.held || pageHidden();

    for (const [key, countdown] of this.countdowns) {
      if (waiting || !shown.has(key)) countdown.hold();
    }

    if (waiting) return;

    for (const key of shown) this.countdownFor(key)?.run();
  }

  private countdownFor(key: string) {
    const view = toastViews.getState()[key];
    const timeout = TIMEOUTS[view?.kind ?? 'error'];

    if (!timeout || view?.stays) return;

    const countdown = this.countdowns.get(key) ?? new Countdown(timeout, () => this.close(key));

    this.countdowns.set(key, countdown);

    return countdown;
  }
}

export const toastQueue = new AppToastQueue();

const viewOf = (
  kind: ToastKind,
  title: string,
  { detail, error, action, link, retry, id, stays }: ToastOptions = {},
): ToastView => ({
  kind,
  title,
  detail: detail ?? (error === undefined ? undefined : errorText(error)),
  action: action ?? (retry && { label: 'Try again', onPress: retry }),
  link,
  id,
  stays,
});

const merges = (open: ToastView, view: ToastView) =>
  !open.action &&
  !view.action &&
  open.kind !== 'working' &&
  open.id === undefined &&
  open.kind === view.kind &&
  open.title === view.title &&
  open.detail === view.detail;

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
  retry?: () => void;
};

const promise = <T>(work: Promise<T>, labels: PromiseLabels<T>): string => {
  // Bypass show() deduplication so concurrent runs with the same label keep separate toasts.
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

export const toast = {
  show: raise('neutral'),
  success: raise('success'),
  info: raise('info'),
  warning: raise('warning'),
  error: raise('error'),
  promise,
  update: (key: string, kind: ToastKind, title: string, options?: ToastOptions) =>
    toastQueue.change(key, viewOf(kind, title, options)),
  close: (key: string) => toastQueue.close(key),
};

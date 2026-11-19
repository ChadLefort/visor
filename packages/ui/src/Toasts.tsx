import {
  CircleAlert,
  CircleCheck,
  Info,
  LoaderCircle,
  type LucideIcon,
  TriangleAlert,
  X,
} from 'lucide-react';
import { type FC, useEffect } from 'react';
import {
  type QueuedToast,
  Text,
  UNSTABLE_Toast as Toast,
  UNSTABLE_ToastContent as ToastContent,
  UNSTABLE_ToastRegion as ToastRegion,
} from 'react-aria-components';
import { useStore } from 'zustand';

import { Button, IconButton } from './controls';
import { isAssertive, type ToastKind, toastQueue, type ToastView, toastViews } from './toast';

const ICONS: Partial<Record<ToastKind, LucideIcon>> = {
  success: CircleCheck,
  working: LoaderCircle,
  info: Info,
  warning: TriangleAlert,
  error: CircleAlert,
};

const ToastItem: FC<{ toast: QueuedToast<ToastView> }> = ({ toast }) => {
  const view = useStore(toastViews, (views) => views[toast.key]) ?? toast.content;
  const Icon = ICONS[view.kind];
  const { action } = view;

  return (
    <Toast
      toast={toast}
      className="toast"
      data-popup
      data-kind={view.kind}
      data-detail={view.detail ? '' : undefined}
      data-toast-key={toast.key}
    >
      <div className="toast-body">
        {Icon && (
          <Icon
            size={18}
            className={view.kind === 'working' ? 'toast-icon spin' : 'toast-icon'}
            aria-hidden="true"
          />
        )}
        <ToastContent className="toast-content" role={isAssertive(view.kind) ? 'alert' : 'status'}>
          <Text slot="title" elementType="div" className="toast-title">
            {view.title}
          </Text>
          {view.detail && (
            <Text slot="description" elementType="div" className="toast-detail">
              {view.detail}
            </Text>
          )}
        </ToastContent>
      </div>
      {action && (
        <Button
          className="text-button toast-action"
          onPress={() => {
            toastQueue.close(toast.key);
            action.onPress();
          }}
        >
          {action.label}
        </Button>
      )}
      <IconButton label="Close" slot="close" className="toast-close">
        <X size={15} aria-hidden="true" />
      </IconButton>
    </Toast>
  );
};

const inRegion = (node: EventTarget | null) =>
  node instanceof Element && Boolean(node.closest('.toast-region'));

/**
 * Escape closes the focused toast, since React Aria's toast passes no key handlers on. F6 or Shift+F6
 * from the toasts goes back to where focus was before them: the region is the app's only React Aria
 * landmark, so the landmark keys run off its end, which React Aria lets us take.
 */
const useRegionKeys = () => {
  useEffect(() => {
    let before: HTMLElement | undefined;

    const remember = (event: FocusEvent) => {
      if (!inRegion(event.target) || inRegion(event.relatedTarget)) return;

      before = event.relatedTarget instanceof HTMLElement ? event.relatedTarget : undefined;
    };

    // Back where focus was, or the page's main content when it came from nowhere, like the body.
    const goBack = (event: Event) => {
      const back = before?.isConnected ? before : document.getElementById('main-content');

      if (!inRegion(event.target) || !back) return;

      event.preventDefault();
      back.focus();
    };

    const keys = (event: KeyboardEvent) => {
      if (!inRegion(event.target)) return;

      // F6 stays in the page: React Aria or the step back above moves focus, never the browser,
      // which would take it to the address bar.
      if (event.key === 'F6') {
        event.preventDefault();

        return;
      }

      const key =
        event.key === 'Escape' && event.target instanceof Element
          ? event.target.closest<HTMLElement>('[data-toast-key]')?.dataset.toastKey
          : undefined;

      if (!key) return;

      event.stopPropagation();
      toastQueue.close(key);
    };

    document.addEventListener('focusin', remember);
    document.addEventListener('react-aria-landmark-navigation', goBack);
    document.addEventListener('keydown', keys);

    return () => {
      document.removeEventListener('focusin', remember);
      document.removeEventListener('react-aria-landmark-navigation', goBack);
      document.removeEventListener('keydown', keys);
    };
  }, []);
};

/**
 * Where every toast shows, mounted once in the app's root so a toast outlives what raised it. It's
 * a landmark F6 reaches, and Vim leaves it out of its panes as it does other overlays.
 */
export const Toasts: FC = () => {
  useRegionKeys();

  return (
    <ToastRegion queue={toastQueue} className="toast-region" data-vim-pane="off">
      {({ toast }) => <ToastItem toast={toast} />}
    </ToastRegion>
  );
};

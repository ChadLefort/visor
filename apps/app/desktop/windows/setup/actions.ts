import * as z from 'zod/mini';

const BUTTONS = [
  'another-visor',
  'back',
  'cancel',
  'check-again',
  'choose-distro',
  'connect-network',
  'get-update',
  'install-ubuntu',
  'install-wsl',
  'not-now',
  'open-guide',
  'restart-later',
  'restart-now',
  'try-again',
  'update-wsl',
] as const;

const SetupActionSchema = z.discriminatedUnion('action', [
  z.object({ action: z.enum(BUTTONS) }),
  z.object({ action: z.enum(['choose', 'upgrade']), distro: z.string() }),
  z.object({
    action: z.literal('make-user'),
    name: z.string(),
    password: z.string(),
    again: z.string(),
  }),
  z.object({ action: z.literal('connect'), address: z.string() }),
]);

export type SetupAction = z.infer<typeof SetupActionSchema>;

const MessageSchema = z.object({ token: z.string(), action: z.unknown() });

const READY = 'ready';

export type SetupMessage = SetupAction | { action: typeof READY };

// oxlint-disable-next-line visor/comments -- Electrobun gives every frame of a window the same way to reach the app
/** What the setup page said, once it is known to be that page and to offer what it asks for. */
export const readSetupMessage = (
  detail: unknown,
  { token, offers }: { token: string; offers: (action: string) => boolean },
): SetupMessage | undefined => {
  const message = MessageSchema.safeParse(detail).data;

  if (message?.token !== token) return undefined;

  if (message.action === READY) return { action: READY };

  const action = SetupActionSchema.safeParse(detail).data;

  return action && offers(action.action) ? action : undefined;
};

// oxlint-disable-next-line visor/comments -- WebView2 drops a script sent before the page has loaded
/**
 * Runs in the setup page. It sends clicks on `data-action` buttons and submitted forms, and lets the
 * app change what the card shows once it has said it is ready.
 */
export const setupPreload = (token: string) => `(() => {
  const send = action => window.__electrobunSendToHost({ token: ${JSON.stringify(token)}, ...action });
  document.addEventListener('click', event => {
    const button = event.target.closest('button[type="button"][data-action]');
    if (button) send({ ...button.dataset });
  });
  document.addEventListener('submit', event => {
    event.preventDefault();
    send({ action: event.target.dataset.action, ...Object.fromEntries(new FormData(event.target)) });
  });
  document.addEventListener('DOMContentLoaded', () => {
    const screen = document.getElementById('screen');
    const status = document.getElementById('status');
    if (!screen || !status) return;
    let kind;
    Object.defineProperty(window, '__visorSetup', { value: next => {
      if (next.html !== undefined) {
        const kept = next.kind === kind && document.activeElement?.dataset.action;
        screen.innerHTML = next.html;
        kind = next.kind;
        const focus = screen.querySelector('[aria-invalid="true"]')
          || (kept && screen.querySelector('button[data-action="' + kept + '"]'))
          || screen.querySelector('h1');
        focus?.focus();
        status.textContent = next.status;
      }
      const progress = document.getElementById('progress');
      if (progress) progress.textContent = next.progress;
    } });
    send({ action: ${JSON.stringify(READY)} });
  }, { once: true });
})();`;

export const setupDelivery = (screen: {
  kind: string;
  html?: string;
  status: string;
  progress: string;
}) => `window.__visorSetup?.(${JSON.stringify(screen)});`;

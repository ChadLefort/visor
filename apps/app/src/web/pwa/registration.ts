/**
 * Registers the service worker where the page is secure and the browser has one, without forcing
 * updates or reloads. Installing is optional, so a refusal leaves the page working as it is.
 */
export const registerPwa = () => {
  if (!globalThis.isSecureContext || !globalThis.navigator?.serviceWorker) return;

  void navigator.serviceWorker
    .register('/sw.js', { scope: '/', updateViaCache: 'none' })
    .catch(() => undefined);
};

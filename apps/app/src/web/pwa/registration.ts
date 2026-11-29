export const registerPwa = () => {
  if (!globalThis.isSecureContext || !globalThis.navigator?.serviceWorker) return;

  void navigator.serviceWorker
    .register('/sw.js', { scope: '/', updateViaCache: 'none' })
    .catch(() => undefined);
};

import { expect, it, mock } from 'bun:test';

import { registerPwa } from './registration';

it('registers only in supported secure contexts without forcing updates or reloads', async () => {
  const register = mock(() => Promise.reject(new Error('denied')));

  const page = (secure: boolean, serviceWorker?: object) => {
    Object.defineProperty(globalThis, 'isSecureContext', { value: secure, configurable: true });
    Object.defineProperty(navigator, 'serviceWorker', { value: serviceWorker, configurable: true });
  };

  try {
    page(false, { register });
    registerPwa();
    page(true);
    registerPwa();
    expect(register).not.toHaveBeenCalled();
    page(true, { register });
    registerPwa();
    await Promise.resolve();
    expect(register).toHaveBeenCalledWith('/sw.js', { scope: '/', updateViaCache: 'none' });
  } finally {
    Reflect.deleteProperty(globalThis, 'isSecureContext');
    Reflect.deleteProperty(navigator, 'serviceWorker');
  }
});

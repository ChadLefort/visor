import { AsyncLocalStorage } from 'node:async_hooks';

// Start's request context does not currently populate Router's SSR nonce.
const nonce = new AsyncLocalStorage<string>();
export const withNonce = <T>(value: string, work: () => T): T => nonce.run(value, work);
export const getNonce = () => nonce.getStore();

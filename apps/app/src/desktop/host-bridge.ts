import * as z from 'zod';

export type DesktopBridgeTokens = { home: string; switching: string };

export type DesktopBridgePreloadTokens =
  DesktopBridgeTokens | { home?: undefined; switching: string };

type BridgeReceiver = '__durableDesktopReceive' | '__durableEditorReceive';

const BridgeRequestSchema = z.object({
  token: z.string(),
  kind: z.unknown(),
  payload: z.optional(z.unknown()),
});

export const bridgeRequest = (detail: unknown, tokens: DesktopBridgeTokens) => {
  const parsed = BridgeRequestSchema.safeParse(detail);

  if (!parsed.success) return undefined;

  const { token, kind, payload } = parsed.data;

  if (token !== tokens.home && token !== tokens.switching) return undefined;

  return { home: token === tokens.home, kind, payload };
};

export const bridgeDelivery = (receiver: BridgeReceiver, origin: string, message: unknown) =>
  `(() => { if (window === window.top && self.origin === ${JSON.stringify(origin)}) window.${receiver}?.(${JSON.stringify(message)}); })();`;

export const bridgePrologue = (
  home: string,
  origins: readonly string[],
  tokens: DesktopBridgePreloadTokens,
) => {
  const hasHome = tokens.home !== undefined;
  const allowed = hasHome ? [home, ...origins] : origins.filter((origin) => origin !== home);

  return `
    // The document's own origin: an opaque, CSP-sandboxed page reads "null" here though its address
    // is listed, so it never gets the bridge.
    const here = self.origin;
    const isHome = ${hasHome ? `here === ${JSON.stringify(home)}` : 'false'};
    if (window !== window.top || !${JSON.stringify(allowed)}.includes(here) ||
        typeof window.__electrobunSendToHost !== 'function') return;
    const sendToHost = window.__electrobunSendToHost;
    const token = ${hasHome ? `isHome ? ${JSON.stringify(tokens.home)} : ${JSON.stringify(tokens.switching)}` : JSON.stringify(tokens.switching)};`;
};

export const bridgeCalls = `
    const pending = new Map();
    let nextCall = 0;
    const ask = (kind, payload, unreached, timeoutMs, late = unreached) => new Promise(resolve => {
      const id = ++nextCall;
      const finish = reply => { clearTimeout(timer); pending.delete(id); resolve(reply); };
      const timer = timeoutMs === undefined ? undefined : setTimeout(() => finish(late), timeoutMs);
      pending.set(id, finish);
      try { sendToHost({token, kind, payload: {...payload, id}}); }
      catch { finish(unreached); }
    });
    const answer = message => { pending.get(message.id)?.(message); };`;

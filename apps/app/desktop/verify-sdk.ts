import { strict as assert } from 'node:assert';

import * as z from 'zod/mini';

import hutch from '../hutch.config';
import type { DesktopRPC } from '../src/desktop/protocol';

let sockets = 0;
let nativeMessages = 0;
let claims = 0;
let hostHandler: (message: unknown) => void = () => {};

const page = {
  __electrobunWebviewId: 1,
  __electrobunHostSocketPort: 57_321,
  __electrobun: {
    receiveMessageFromHost: (_message: unknown) => {},
    receiveMessageFromBun: (_message: unknown) => {},
  },
  __electrobunHostBridge: {
    postMessage: (message: string) => {
      nativeMessages += 1;
      hostHandler(JSON.parse(message));
    },
  },
};

class BlockedSocket extends EventTarget {
  static CONNECTING = 0;
  static OPEN = 1;
  readyState = BlockedSocket.CONNECTING;
  constructor(url: string) {
    super();
    assert.equal(url, 'ws://127.0.0.1:57321/socket?webviewId=1');
    sockets += 1;
    queueMicrotask(() => {
      this.readyState = 3;
      this.dispatchEvent(new Event('close'));
    });
  }
}
Object.assign(globalThis, { window: page, WebSocket: BlockedSocket });

type ElectrobunHost = {
  setTransport: (transport: {
    send: (message: unknown) => void;
    registerHandler: (handler: (message: unknown) => void) => void;
  }) => void;
};

type DefineElectrobunRPC = <_Schema, Side extends string>(
  side: Side,
  config: {
    handlers: {
      requests: { claimSession: () => Promise<{ claim: string }> };
      messages: Record<string, never>;
    };
  },
) => ElectrobunHost;

type ElectrobunRPCClient = {
  request: { claimSession: () => Promise<{ claim: string }> };
};

type ElectroviewConstructor = {
  new (options: { rpc: ElectrobunRPCClient }): unknown;
  defineRPC: <_Schema>(config: {
    handlers: { requests: Record<string, never>; messages: Record<string, never> };
  }) => ElectrobunRPCClient;
};

const exported = <T>() => z.custom<T>((value) => typeof value === 'function');

const browserModule: unknown = await import('../.hutch/devkit/api/browser/index.ts');
const rpcModule: unknown = await import('../.hutch/devkit/api/shared/rpc.ts');

const { Electroview } = z.parse(
  z.object({ Electroview: exported<ElectroviewConstructor>() }),
  browserModule,
);

const { defineElectrobunRPC } = z.parse(
  z.object({ defineElectrobunRPC: exported<DefineElectrobunRPC>() }),
  rpcModule,
);

const host = defineElectrobunRPC<DesktopRPC, 'bun'>('bun', {
  handlers: {
    requests: {
      claimSession: async () => {
        claims += 1;

        return { claim: 'isolated-sdk-fixture-only' };
      },
    },
    messages: {},
  },
});

host.setTransport({
  send: (message: unknown) => {
    queueMicrotask(() => page.__electrobun.receiveMessageFromHost(message));
  },
  registerHandler: (handler) => {
    hostHandler = handler;
  },
});

const rpc = Electroview.defineRPC<DesktopRPC>({ handlers: { requests: {}, messages: {} } });

new Electroview({ rpc });
assert.deepEqual(await rpc.request.claimSession(), { claim: 'isolated-sdk-fixture-only' });
assert.equal(claims, 1);
assert.equal(sockets, 1);
assert.equal(nativeMessages, 1);
console.log(JSON.stringify({ sdk: hutch.electrobun.version }));

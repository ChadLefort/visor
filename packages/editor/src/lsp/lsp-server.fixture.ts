import type { Transport } from '@codemirror/lsp-client';

export type LspMessage = {
  jsonrpc?: string;
  id?: number | string;
  method?: string;
  params?: unknown;
  result?: unknown;
};

export class Refused {
  constructor(readonly message: string) {}
}

export const replyTo = ({ id }: LspMessage, answer: unknown) =>
  answer instanceof Refused ? { id, error: { message: answer.message } } : { id, result: answer };

export const fakeServer = <Sent extends LspMessage = LspMessage>(
  answer?: (message: Sent) => unknown,
) => {
  const sent: Sent[] = [];
  const handlers = new Set<(message: string) => void>();

  const receive = (message: object) => {
    for (const handler of handlers) handler(JSON.stringify({ jsonrpc: '2.0', ...message }));
  };

  const transport: Transport = {
    send: (text) => {
      const message = JSON.parse(text) as Sent;

      sent.push(message);

      const answered = answer?.(message);

      if (answer && message.id !== undefined) {
        queueMicrotask(() => receive(replyTo(message, answered)));
      }
    },
    subscribe: (handler) => {
      handlers.add(handler);
    },
    unsubscribe: (handler) => {
      handlers.delete(handler);
    },
  };

  return { transport, sent, receive };
};

import { FakeEventSource } from '../testing/event-source.fixture';
import { replyTo } from './lsp-server.fixture';
import type { LspMessage } from './lsp-server.fixture';

export const answerPosts = <Sent extends LspMessage = LspMessage>(
  answer: (message: Sent) => unknown,
) => {
  const sent: Sent[] = [];

  globalThis.fetch = (async (_path: unknown, options: RequestInit) => {
    const message = JSON.parse(JSON.parse(options.body as string).message) as Sent;

    sent.push(message);

    const answered = answer(message);

    if (answered instanceof Response) return answered;

    if (message.id !== undefined && message.method) {
      const reply = { jsonrpc: '2.0', ...replyTo(message, answered) };

      FakeEventSource.opened.at(-1)?.emit('message', JSON.stringify(reply));
    }

    return Response.json({ ok: true });
  }) as unknown as typeof fetch;

  return sent;
};

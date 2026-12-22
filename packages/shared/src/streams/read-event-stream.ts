import { createParser } from 'eventsource-parser';

type EventStreamReader = {
  signal: AbortSignal;
  active: () => boolean;
  event: (event: string, data: string) => void;
};

export const readEventStream = async (
  body: ReadableStream<Uint8Array>,
  { signal, active, event: onEvent }: EventStreamReader,
) => {
  const reader = body.getReader();
  const decoder = new TextDecoder();

  const parser = createParser({
    onEvent: ({ event = 'message', data }) => onEvent(event, data),
  });

  const stopReading = () => {
    void reader.cancel().catch(() => {});
  };

  signal.addEventListener('abort', stopReading, { once: true });

  try {
    while (active()) {
      const read = await reader.read();

      if (read.done || !active()) {
        break;
      }

      parser.feed(decoder.decode(read.value, { stream: true }));
    }
  } finally {
    signal.removeEventListener('abort', stopReading);
    await reader.cancel().catch(() => {});
  }
};

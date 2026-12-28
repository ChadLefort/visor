export const released = (response: Response, finish: () => void) => {
  if (!response.body || response.headers.get('Content-Type') !== 'text/event-stream') {
    finish();

    return response;
  }

  const reader = response.body.getReader();

  const body = new ReadableStream<Uint8Array>({
    pull: async (controller) => {
      const chunk = await reader.read().catch((error: unknown) => {
        finish();
        controller.error(error);
      });

      if (!chunk) return;

      if (!chunk.done) {
        controller.enqueue(chunk.value);

        return;
      }

      finish();
      controller.close();
    },
    cancel: (reason) => {
      finish();

      return reader.cancel(reason);
    },
  });

  return new Response(body, response);
};

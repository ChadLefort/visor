type Waiting = { start: () => void; reject: (error: Error) => void; cleanup: () => void };

export class DatabaseAccess {
  private queue: Waiting[] = [];
  private running = false;
  private closing = false;
  private closed?: Promise<void>;

  run<T>(work: () => T | Promise<T>, signal?: AbortSignal): Promise<T> {
    return this.admit(work, signal, false);
  }

  private admit<T>(
    work: () => T | Promise<T>,
    signal: AbortSignal | undefined,
    terminal: boolean,
  ): Promise<T> {
    if (this.closing) return Promise.reject(new Error('Database access is closed.'));

    if (signal?.aborted) {
      return Promise.reject(new DOMException('Database operation cancelled.', 'AbortError'));
    }

    if (!terminal && this.queue.length >= 1024) {
      return Promise.reject(new Error('Database access queue is full.'));
    }

    return new Promise<T>((resolve, reject) => {
      let timer: ReturnType<typeof setTimeout> | undefined;

      const cancel = (error: Error) => {
        const index = this.queue.indexOf(waiting);

        if (index < 0) return;

        this.queue.splice(index, 1);
        waiting.cleanup();
        reject(error);
      };

      const abandon = () =>
        cancel(new DOMException('Database operation cancelled before admission.', 'AbortError'));

      const waiting: Waiting = {
        reject,
        cleanup: () => {
          clearTimeout(timer);
          signal?.removeEventListener('abort', abandon);
        },
        start: () => {
          waiting.cleanup();
          this.running = true;
          // Cancellation never releases a running callback's ownership early.
          Promise.resolve()
            .then(work)
            .then(resolve, reject)
            .finally(() => {
              this.running = false;
              this.next();
            });
        },
      };

      if (!this.running && !this.queue.length) waiting.start();
      else {
        this.queue.push(waiting);
        signal?.addEventListener('abort', abandon, { once: true });

        if (!terminal) {
          timer = setTimeout(
            () => cancel(new Error('Database operation waited 30 seconds without admission.')),
            30_000,
          );
        }
      }
    });
  }

  private next() {
    this.queue.shift()?.start();
  }

  close(work: () => void): Promise<void> {
    return (this.closed ??= (async () => {
      const closing = this.admit(work, undefined, true);

      this.closing = true;
      await closing;
    })());
  }
}

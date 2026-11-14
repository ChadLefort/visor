/** Errors already live on the mutation. Event handlers need no rejected promise, and their
 * success work must still finish if navigation unmounts the original observer. */
export const writeAction =
  <Input, Result>(send: (input: Input) => Promise<Result>) =>
  (input: Input, onSuccess?: (result: Result) => unknown): void => {
    void send(input)
      .then(onSuccess)
      .catch(() => {});
  };

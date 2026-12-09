import { useEffect, useEffectEvent, useState } from 'react';

type Ask<T> = { key: string; load: (signal: AbortSignal) => Promise<T> };

type Answer<T> = { key: string; asked: string; data?: T; failed: boolean };

export const useRead = <T>(ask: Ask<T> | undefined, version = '') => {
  const [attempt, setAttempt] = useState(0);
  const [answer, setAnswer] = useState<Answer<T>>();
  const key = ask?.key;
  const asked = `${version}\n${attempt}`;
  const load = useEffectEvent((signal: AbortSignal) => ask?.load(signal));

  useEffect(() => {
    if (key === undefined) return;

    const abort = new AbortController();

    void load(abort.signal)?.then(
      (data) => setAnswer({ key, asked, data, failed: false }),
      () => {
        if (abort.signal.aborted) return;

        setAnswer((last) => ({
          key,
          asked,
          data: last?.key === key ? last.data : undefined,
          failed: true,
        }));
      },
    );

    return () => abort.abort();
  }, [key, asked]);

  const current = answer?.key === key ? answer : undefined;

  const status: 'loading' | 'failed' | 'ready' =
    current?.asked !== asked ? 'loading' : current.failed ? 'failed' : 'ready';

  return { status, data: current?.data, retry: () => setAttempt((count) => count + 1) };
};

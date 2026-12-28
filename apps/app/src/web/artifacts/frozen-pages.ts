import { persistedStore } from '@visor/ui/state/persisted';
import { useEffect, useId } from 'react';
import * as z from 'zod/mini';

const STARTING_MS = 2000;
const BEAT_MS = 1000;
const STUCK_MS = 3 * BEAT_MS;
const ENOUGH = 2;

const RunSchema = z.object({ src: z.string(), starting: z.boolean() });

type Run = z.infer<typeof RunSchema>;

type Kept = {
  windows: Record<string, { at: number; running: Run[] }>;
  strikes: Record<string, number>;
};

const kept = persistedStore<Kept>({
  key: 'visor:artifacts:running',
  defaults: { windows: {}, strikes: {} },
  schema: z.object({
    windows: z.record(z.string(), z.object({ at: z.number(), running: z.array(RunSchema) })),
    strikes: z.record(z.string(), z.number()),
  }),
});

const HERE = String(performance.timeOrigin);
const running = new Map<string, Run>();

let beating: ReturnType<typeof setInterval> | undefined;

// oxlint-disable-next-line visor/comments -- browsers slow a hidden window's timers down to one a minute
// A hidden window would miss its beats without being stuck, so it leaves no mark.
const beat = () =>
  kept.setState(({ windows: { [HERE]: _here, ...others }, strikes }) => ({
    windows:
      running.size && !document.hidden
        ? { ...others, [HERE]: { at: Date.now(), running: [...running.values()] } }
        : others,
    strikes,
  }));

const follow = () => {
  clearInterval(beating);
  beating = running.size && !document.hidden ? setInterval(beat, BEAT_MS) : undefined;
  beat();
};

const leave = () => {
  clearInterval(beating);

  const closed = new Set(
    [...running.values()].flatMap(({ src, starting }) => (starting ? [] : [src])),
  );

  kept.setState(({ windows: { [HERE]: _here, ...others }, strikes }) => ({
    windows: others,
    strikes: Object.fromEntries(Object.entries(strikes).filter(([src]) => !closed.has(src))),
  }));
};

export const forgetFreeze = (src: string) =>
  kept.setState(({ windows, strikes: { [src]: _strikes, ...strikes } }) => ({ windows, strikes }));

// oxlint-disable-next-line visor/comments -- Safari and WebKitGTK run a sandboxed frame on the app's own thread
// There a page in an endless loop freezes the app too, each time its chat opens, and the window dies
// with its marks in place. So does an app that is killed or loses power, so a page that was past
// its start has to be there twice in a row.
const countStuck = () => {
  const { windows, strikes } = kept.getState();
  const stuck = Object.entries(windows).filter(([, { at }]) => Date.now() - at > STUCK_MS);

  if (!stuck.length) return;

  const counted = { ...strikes };
  const others = { ...windows };

  for (const [id, window] of stuck) {
    const starting = new Set(window.running.flatMap((run) => (run.starting ? [run.src] : [])));

    for (const src of new Set(window.running.map((run) => run.src))) {
      counted[src] = (counted[src] ?? 0) + (starting.has(src) ? ENOUGH : 1);
    }

    delete others[id];
  }

  kept.setState({ windows: others, strikes: counted });
};

countStuck();

export const frozeLastTime = (src: string) => (kept.getState().strikes[src] ?? 0) >= ENOUGH;

const start = (id: string, src: string) => {
  if (!running.size) {
    addEventListener('pagehide', leave);
    addEventListener('pageshow', follow);
    document.addEventListener('visibilitychange', follow);
  }

  running.set(id, { src, starting: true });
  follow();
};

const stop = (id: string) => {
  const run = running.get(id);

  running.delete(id);
  follow();

  if (run && !run.starting) forgetFreeze(run.src);

  if (!running.size) {
    removeEventListener('pagehide', leave);
    removeEventListener('pageshow', follow);
    document.removeEventListener('visibilitychange', follow);
  }
};

export const useMarkRunning = (src: string, loaded: boolean) => {
  const id = useId();

  useEffect(() => {
    start(id, src);

    return () => stop(id);
  }, [id, src]);

  useEffect(() => {
    if (!loaded) return;

    const settling = setTimeout(() => {
      running.set(id, { src, starting: false });
      beat();
    }, STARTING_MS);

    return () => clearTimeout(settling);
  }, [id, src, loaded]);
};

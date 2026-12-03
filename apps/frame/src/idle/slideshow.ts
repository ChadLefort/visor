import { FRAME_PHOTO_FOCUS } from '@visor/shared/frame/frame';

import { createSequence } from './sequence';
import type { PhotoOrder, Sequence } from './sequence';

/** How long a crossfade takes; `idle.css` uses the same. */
export const FADE_MS = 1200;

const RETRY_MS = 10_000;

/** The gap between two portrait photos shown side by side; `idle.css` uses the same. */
const PAIR_GAP = 16;

const CROP_LIMIT = 0.1;

type Size = { width: number; height: number };

export type Focus = readonly [number, number];

type Classes = Pick<DOMTokenList, 'add' | 'remove' | 'contains'>;

type Photo = Pick<HTMLImageElement, 'decode' | 'removeAttribute'> & {
  src: string;
  style: Pick<CSSStyleDeclaration, 'objectPosition'>;
  readonly naturalWidth: number;
  readonly naturalHeight: number;
  classList: Classes;
};

export type Slide = { classList: Classes; photos: readonly [Photo, Photo] };

type Timers = {
  setTimer: (run: () => void, ms: number) => ReturnType<typeof setTimeout>;
  clearTimer: (timer: ReturnType<typeof setTimeout>) => void;
};

const browserTimers: Timers = {
  setTimer: (run, ms) => setTimeout(run, ms),
  clearTimer: (timer) => clearTimeout(timer),
};

export const fitFor = (photo: Size, box: Size, mode: 'fit' | 'fill') => {
  if (mode === 'fill' || !photo.width || !photo.height || !box.width || !box.height) return 'cover';

  const photoRatio = photo.width / photo.height;
  const boxRatio = box.width / box.height;
  const crop = photoRatio > boxRatio ? 1 - boxRatio / photoRatio : 1 - photoRatio / boxRatio;

  return crop <= CROP_LIMIT ? 'cover' : 'contain';
};

const sidePosition = (scaled: number, box: number, focus: number) => {
  const overflow = scaled - box;

  if (overflow < 0.5) return 50;

  const shift = Math.min(Math.max(focus * scaled - box / 2, 0), overflow);

  return Math.round((shift / overflow) * 1000) / 10;
};

export const coverPosition = (photo: Size, box: Size, focus: Focus = FRAME_PHOTO_FOCUS) => {
  const scale = Math.max(box.width / photo.width, box.height / photo.height) || 1;

  return {
    x: sidePosition(photo.width * scale, box.width, focus[0]),
    y: sidePosition(photo.height * scale, box.height, focus[1]),
  };
};

const portrait = (photo: Photo) => photo.naturalHeight > photo.naturalWidth;

const sizeOf = (photo: Photo) => ({ width: photo.naturalWidth, height: photo.naturalHeight });

const fitPhoto = (photo: Photo, box: Size, mode: 'fit' | 'fill', focus: Focus | undefined) => {
  const fit = fitFor(sizeOf(photo), box, mode);

  photo.classList.remove(fit === 'cover' ? 'is-contain' : 'is-cover');
  photo.classList.add(`is-${fit}`);

  if (fit === 'contain') {
    photo.style.objectPosition = '';

    return;
  }

  const { x, y } = coverPosition(sizeOf(photo), box, focus);

  photo.style.objectPosition = `${x}% ${y}%`;
};

type Shown = { first: number; second?: number };

const timerSet = (timers: Timers) => {
  const pending = new Set<ReturnType<typeof setTimeout>>();

  return {
    later: (run: () => void, wait: number) => {
      const timer = timers.setTimer(() => {
        pending.delete(timer);
        run();
      }, wait);

      pending.add(timer);

      return timer;
    },
    cancel: (timer: ReturnType<typeof setTimeout>) => {
      timers.clearTimer(timer);
      pending.delete(timer);
    },
    clear: () => {
      for (const timer of pending) timers.clearTimer(timer);

      pending.clear();
    },
  };
};

export type Preload = (url: string) => Promise<boolean>;

const browserPreload: Preload = (url) => {
  const image = new Image();

  image.src = url;

  return image.decode().then(
    () => true,
    () => false,
  );
};

const clear = (photo: Photo) => {
  photo.classList.remove('is-ready');
  photo.removeAttribute('src');
};

const failed = new Set<string>();

const loads = async (photo: Photo, url: string | undefined, preload: Preload) => {
  if (!url) return false;

  if (!(await preload(url))) {
    if (!failed.has(url)) console.warn(`A photo didn't load and is skipped: ${url}`);

    failed.add(url);
    clear(photo);

    return false;
  }

  photo.classList.remove('is-ready');
  photo.src = url;

  try {
    await photo.decode();
  } catch {
    clear(photo);

    return false;
  }

  photo.classList.add('is-ready');

  return true;
};

const partner = async (
  photo: Photo,
  first: number,
  target: Shown | undefined,
  sequence: Sequence,
  urls: readonly string[],
  preload: Preload,
) => {
  if (target) {
    const { second } = target;

    return second !== undefined && (await loads(photo, urls[second], preload)) ? second : undefined;
  }

  const candidate = sequence.peek();

  if (candidate === first || !(await loads(photo, urls[candidate], preload)) || !portrait(photo)) {
    return undefined;
  }

  return sequence.take();
};

const placeSlide = (
  back: Slide,
  shown: Shown,
  screen: Size,
  fit: 'fit' | 'fill',
  focus: readonly (Focus | undefined)[],
) => {
  const [first, second] = back.photos;

  if (shown.second !== undefined) {
    const half = { width: (screen.width - PAIR_GAP) / 2, height: screen.height };

    back.classList.add('is-pair');
    fitPhoto(first, half, fit, focus[shown.first]);
    fitPhoto(second, half, fit, focus[shown.second]);
  } else {
    back.classList.remove('is-pair');
    clear(second);
    fitPhoto(first, screen, fit, focus[shown.first]);
  }
};

let memory: { key: string; sequence: Sequence; shown?: Shown } | undefined;

const HISTORY = 50;

const remember = (urls: readonly string[], order: PhotoOrder, random: () => number) => {
  const key = `${order}\n${urls.join('\n')}`;

  if (memory?.key !== key) memory = { key, sequence: createSequence(urls.length, order, random) };

  return memory;
};

const clearSlides = (slides: readonly Slide[]) => {
  for (const slide of slides) {
    slide.classList.remove('is-front');

    for (const photo of slide.photos) clear(photo);
  }
};

const layerFades = (slides: readonly [Slide, Slide], clock: ReturnType<typeof timerSet>) => {
  const letGo = new Map<Slide, ReturnType<typeof setTimeout>>();
  let front = 1;

  return {
    prepare: () => {
      const layer = front === 0 ? slides[1] : slides[0];
      const pending = letGo.get(layer);

      if (pending !== undefined) clock.cancel(pending);

      letGo.delete(layer);
      layer.classList.add('is-gone');

      return layer;
    },
    cross: (back: Slide) => {
      const old = slides[front];

      back.classList.remove('is-gone');
      back.classList.add('is-front');
      old.classList.remove('is-front');
      front = front === 0 ? 1 : 0;
      letGo.set(
        old,
        clock.later(() => {
          letGo.delete(old);

          if (old.classList.contains('is-front')) return;

          for (const photo of old.photos) clear(photo);
        }, FADE_MS + 100),
      );
    },
  };
};

const loadSlide = async (
  back: Slide,
  index: number,
  target: Shown | undefined,
  sequence: Sequence,
  urls: readonly string[],
  preload: Preload,
): Promise<Shown | undefined> => {
  const [first, second] = back.photos;

  if (!(await loads(first, urls[index], preload))) return undefined;

  const paired =
    urls.length > 2 && portrait(first)
      ? await partner(second, index, target, sequence, urls, preload)
      : undefined;

  return paired === undefined ? { first: index } : { first: index, second: paired };
};

const slideTrack = (urls: readonly string[], order: PhotoOrder, random: () => number) => {
  const remembered = remember(urls, order, random);
  const past: Shown[] = [];
  let shown: Shown | undefined;

  return {
    sequence: remembered.sequence,
    initial: remembered.shown,
    show: (next: Shown) => {
      shown = next;
      remembered.shown = next;
    },
    skip: (index: number) => {
      shown = { first: index };
    },
    record: () => {
      if (!shown) return;

      past.push(shown);

      if (past.length > HISTORY) past.shift();
    },
    previous: () => {
      const before = past.pop();

      if (before) return before;

      return order === 'album' && shown
        ? { first: (shown.first - 1 + urls.length) % urls.length }
        : undefined;
    },
  };
};

// A retry past a photo that failed runs paused too, or the screen would stay empty.
const createAdvance = (
  clock: ReturnType<typeof timerSet>,
  multi: boolean,
  paused: boolean,
  onAdvance: () => void,
) => {
  let timer: ReturnType<typeof setTimeout> | undefined;

  return (wait: number, retry = false) => {
    if (timer !== undefined) clock.cancel(timer);

    timer = multi && (retry || !paused) ? clock.later(onAdvance, wait) : undefined;
  };
};

export type SlideshowOptions = {
  slides: readonly [Slide, Slide];
  urls: readonly string[];
  focus?: readonly (Focus | undefined)[];
  ms: number;
  fit: 'fit' | 'fill';
  order?: PhotoOrder;
  paused?: boolean;
  box: () => Size;
  timers?: Timers;
  random?: () => number;
  preload?: Preload;
};

export const runSlideshow = (options: SlideshowOptions) => {
  const { slides, urls, focus = [], ms, fit, order = 'album', paused = false, box } = options;
  const preload = options.preload ?? browserPreload;
  const count = urls.length;
  const track = slideTrack(urls, order, options.random ?? Math.random);
  const clock = timerSet(options.timers ?? browserTimers);
  const layers = layerFades(slides, clock);
  let stopped = false;
  let turn = 0;

  const schedule = createAdvance(clock, count > 1, paused, () => step(1));

  const show = async (target?: Shown) => {
    const mine = ++turn;
    const back = layers.prepare();
    const index = target?.first ?? track.sequence.take();
    const next = await loadSlide(back, index, target, track.sequence, urls, preload);

    if (mine !== turn || stopped) return;

    if (!next) {
      track.skip(index);
      schedule(Math.min(ms, RETRY_MS), true);

      return;
    }

    track.show(next);
    placeSlide(back, next, box(), fit, focus);
    layers.cross(back);
    schedule(ms);
  };

  const step = (direction: 1 | -1) => {
    if (stopped || count < 2) return;

    if (direction === 1) {
      track.record();

      return void show();
    }

    const before = track.previous();

    if (before) void show(before);
  };

  if (count) void show(track.initial);

  return {
    next: () => step(1),
    previous: () => step(-1),
    stop: () => {
      stopped = true;
      clock.clear();
      clearSlides(slides);
    },
  };
};

export type Slideshow = ReturnType<typeof runSlideshow>;

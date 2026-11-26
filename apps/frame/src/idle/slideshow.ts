import { FRAME_PHOTO_FOCUS } from '@visor/shared/frame';

import { createSequence, type PhotoOrder, type Sequence } from './sequence';

/** How long a crossfade takes; `idle.css` uses the same. */
export const FADE_MS = 1200;

const RETRY_MS = 10_000;

/** The gap between two portrait photos shown side by side; `idle.css` uses the same. */
const PAIR_GAP = 16;

/** Cover the screen only when that crops at most this share of the photo in either direction. */
const CROP_LIMIT = 0.1;

type Size = { width: number; height: number };

/** Where to keep a photo when it's cropped, as `[x, y]` shares of its width and height. */
export type Focus = readonly [number, number];

type Classes = Pick<DOMTokenList, 'add' | 'remove' | 'contains'>;

type Photo = Pick<HTMLImageElement, 'decode' | 'removeAttribute'> & {
  src: string;
  style: Pick<CSSStyleDeclaration, 'objectPosition'>;
  readonly naturalWidth: number;
  readonly naturalHeight: number;
  classList: Classes;
};

/** One layer of the crossfade: a single photo, or two portrait photos side by side. */
export type Slide = { classList: Classes; photos: readonly [Photo, Photo] };

type Timers = {
  setTimer: (run: () => void, ms: number) => ReturnType<typeof setTimeout>;
  clearTimer: (timer: ReturnType<typeof setTimeout>) => void;
};

const browserTimers: Timers = {
  setTimer: (run, ms) => setTimeout(run, ms),
  clearTimer: (timer) => clearTimeout(timer),
};

/**
 * How a photo fills `box`: covering it when the crop is small, else whole on the theme's ground.
 * `fill`, the owner's choice, always covers.
 */
export const fitFor = (photo: Size, box: Size, mode: 'fit' | 'fill') => {
  if (mode === 'fill' || !photo.width || !photo.height || !box.width || !box.height) return 'cover';

  const photoRatio = photo.width / photo.height;
  const boxRatio = box.width / box.height;
  const crop = photoRatio > boxRatio ? 1 - boxRatio / photoRatio : 1 - photoRatio / boxRatio;

  return crop <= CROP_LIMIT ? 'cover' : 'contain';
};

// Along one side: how far to move the photo so `focus` sits at the box's middle, kept from showing
// past the photo's edge, as an `object-position` share of the overflow.
const sidePosition = (scaled: number, box: number, focus: number) => {
  const overflow = scaled - box;

  if (overflow < 0.5) return 50;

  const shift = Math.min(Math.max(focus * scaled - box / 2, 0), overflow);

  return Math.round((shift / overflow) * 1000) / 10;
};

/**
 * Where a covering photo sits in `box`, as `object-position` percentages: its focus as near the
 * middle as the crop allows, or without one a point centered across and a little above the middle.
 */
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

/** What one slide shows: a photo, or two portrait ones side by side, by their place in the list. */
type Shown = { first: number; second?: number };

/** Timers that can all be cleared at once, for the slideshow's stop. */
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

/** Fetches and decodes a photo off screen, answering whether it can show. */
export type Preload = (url: string) => Promise<boolean>;

const browserPreload: Preload = (url) => {
  const image = new Image();

  image.src = url;

  return image.decode().then(
    () => true,
    () => false,
  );
};

/** A layer's photo let go: no `src`, and hidden until another is ready. */
const clear = (photo: Photo) => {
  photo.classList.remove('is-ready');
  photo.removeAttribute('src');
};

// Each photo that wouldn't load is said once, in the WebView's console.
const failed = new Set<string>();

/**
 * Puts a photo on a layer only once it has loaded and decoded off screen, then decodes it there
 * too and marks it ready, the class that lets it paint. One that fails leaves the layer cleared.
 */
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

/**
 * The second photo of a portrait's slide, by its place in the list: the one shown with it before,
 * or the next in the order when that's a portrait too.
 */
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

  if (candidate === first || !(await loads(photo, urls[candidate], preload)) || !portrait(photo))
    return undefined;

  return sequence.take();
};

/** Fits a slide's photos, each by its own focus, to the screen or to a half each for a pair. */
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

// The order's place and the slide on show, so coming back from the dashboard goes on from there.
// A new list or order starts over.
let memory: { key: string; sequence: Sequence; shown?: Shown } | undefined;

const HISTORY = 50;

/** The order's place for this list, going on from before unless the list or order changed. */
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

/**
 * The two layers' crossfade: the back takes the front and the old layer lets go of its photos once
 * it has faded, unless it's wanted again first. A layer about to take a new photo is hidden at
 * once, even mid-fade, so a photo never changes on screen.
 */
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

  // Two portrait photos in a row share the screen, as one slide.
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

      // With nothing shown before, the album's own order still goes back a photo.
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
  /** Each photo's focus, by its place in `urls`, for where a covering photo is cropped. */
  focus?: readonly (Focus | undefined)[];
  ms: number;
  fit: 'fit' | 'fill';
  /** The album's order, shuffled, or random. */
  order?: PhotoOrder;
  /** Stays on the slide it shows first, unless a swipe changes it. */
  paused?: boolean;
  /** The screen's size, read when a slide is placed. */
  box: () => Size;
  timers?: Timers;
  random?: () => number;
  preload?: Preload;
};

/**
 * Shows `urls` one slide after another on two stacked layers, without React: the back layer loads
 * and decodes the next photo in the owner's order, and the one after beside it when both are
 * portrait, then takes the front with an opacity crossfade; the old layer drops its photos once it
 * has faded. A photo that fails to load is skipped. `next` changes slide at once, `previous` goes
 * back to the slide shown before, and both restart the timer; `stop` clears both layers. Paused, it
 * shows the slide it was on and moves only on a swipe, or past a photo that failed.
 */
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

  /** Shows `target`, a slide shown before, or else the next in the order. */
  const show = async (target?: Shown) => {
    const mine = ++turn;
    const back = layers.prepare();
    const index = target?.first ?? track.sequence.take();
    const next = await loadSlide(back, index, target, track.sequence, urls, preload);

    if (mine !== turn || stopped) return;

    if (!next) {
      // Passed over: the next step takes the one after it.
      track.skip(index);
      schedule(Math.min(ms, RETRY_MS), true);

      return;
    }

    track.show(next);
    placeSlide(back, next, box(), fit, focus);
    layers.cross(back);
    schedule(ms);
  };

  /** One slide on in the order, or back to the slide shown before. */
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

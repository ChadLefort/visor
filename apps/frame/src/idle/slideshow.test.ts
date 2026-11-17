import { expect, it } from 'bun:test';

import { coverPosition, FADE_MS, fitFor, type Focus, runSlideshow, type Slide } from './slideshow';

class FakeClasses {
  readonly names = new Set<string>();
  add = (...names: string[]) => names.forEach((name) => this.names.add(name));
  remove = (...names: string[]) => names.forEach((name) => this.names.delete(name));
  contains = (name: string) => this.names.has(name);
}

// A photo's size comes from its address, like `/w1200h1600`; `/broken` never loads.
class FakePhoto {
  src = '';
  readonly classList = new FakeClasses();
  readonly style = { objectPosition: '' };

  get naturalWidth() {
    return Number(/w(\d+)/.exec(this.src)?.[1] ?? 1280);
  }

  get naturalHeight() {
    return Number(/h(\d+)/.exec(this.src)?.[1] ?? 800);
  }

  decode() {
    return this.src.includes('broken') ? Promise.reject(new Error('broken')) : Promise.resolve();
  }

  removeAttribute() {
    this.src = '';
  }
}

const slide = () => {
  const photos = [new FakePhoto(), new FakePhoto()] as const;

  return { classList: new FakeClasses(), photos } satisfies Slide;
};

const timers = () => {
  const queue: { run: () => void; ms: number; handle: ReturnType<typeof setTimeout> }[] = [];

  return {
    queue,
    timers: {
      setTimer: (run: () => void, ms: number) => {
        const handle = setTimeout(() => undefined, 0);

        queue.push({ run, ms, handle });

        return handle;
      },
      clearTimer: (handle: ReturnType<typeof setTimeout>) => {
        const index = queue.findIndex((timer) => timer.handle === handle);

        if (index >= 0) queue.splice(index, 1);
      },
    },
    /** Runs the next timer that waits `ms`. */
    run: (ms: number) => {
      const index = queue.findIndex((timer) => timer.ms === ms);
      const [timer] = queue.splice(index, 1);

      timer?.run();
    },
  };
};

const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

const start = (
  urls: string[],
  fit: 'fit' | 'fill' = 'fit',
  order: 'album' | 'shuffle' | 'random' = 'album',
  random: () => number = Math.random,
  focus: (Focus | undefined)[] = [],
  paused = false,
) => {
  const slides = [slide(), slide()] as const;
  const clock = timers();

  const show = runSlideshow({
    slides,
    urls,
    focus,
    ms: 8000,
    fit,
    order,
    paused,
    random,
    box: () => ({ width: 1280, height: 800 }),
    timers: clock.timers,
    // `/broken` never loads, as a 404 wouldn't.
    preload: (url) => Promise.resolve(!url.includes('broken')),
  });

  const front = () => slides.find((one) => one.classList.contains('is-front'));
  const shown = () => (front()?.photos ?? []).map((photo) => photo.src).filter(Boolean);
  const loaded = () => slides.flatMap((one) => one.photos).filter((photo) => photo.src).length;

  return { slides, clock, show, front, shown, loaded };
};

it('covers the screen only when that crops little, and always for fill', () => {
  const screen = { width: 1280, height: 800 };

  expect(fitFor({ width: 1280, height: 800 }, screen, 'fit')).toBe('cover');
  expect(fitFor({ width: 1440, height: 960 }, screen, 'fit')).toBe('cover');
  expect(fitFor({ width: 1600, height: 1200 }, screen, 'fit')).toBe('contain');
  expect(fitFor({ width: 800, height: 1200 }, screen, 'fit')).toBe('contain');
  expect(fitFor({ width: 800, height: 1200 }, screen, 'fill')).toBe('cover');
  // A portrait in half the screen: 632 by 800.
  expect(fitFor({ width: 600, height: 800 }, { width: 632, height: 800 }, 'fit')).toBe('cover');
});

it('crops a covering photo to put its focus in the middle, as far as the photo reaches', () => {
  const screen = { width: 1280, height: 800 };
  // 1600 by 1200 covers at 1280 by 960: 160 px to crop top and bottom together.
  const tall = { width: 1600, height: 1200 };

  // Without a focus, a point 0.4 down comes to the middle: 384 px down, so here the top stays.
  expect(coverPosition(tall, screen)).toEqual({ x: 50, y: 0 });
  // A portrait covers at 1280 by 1920: 768 px down, up 368 of the 1120 to crop.
  expect(coverPosition({ width: 800, height: 1200 }, screen)).toEqual({ x: 50, y: 32.9 });
  expect(coverPosition(tall, screen, [0.5, 0.5])).toEqual({ x: 50, y: 50 });
  // 0.55 of 960 is 528 px down; up 128 of the 160 puts it at the middle.
  expect(coverPosition(tall, screen, [0.5, 0.55])).toEqual({ x: 50, y: 80 });
  // Near an edge the crop stops at the photo's edge.
  expect(coverPosition(tall, screen, [0.5, 0.3])).toEqual({ x: 50, y: 0 });
  expect(coverPosition(tall, screen, [0.5, 0.9])).toEqual({ x: 50, y: 100 });

  // A wide photo crops from the sides, centered without a focus.
  const wide = { width: 2000, height: 800 };

  expect(coverPosition(wide, screen)).toEqual({ x: 50, y: 50 });
  expect(coverPosition(wide, screen, [0.6, 0.2])).toEqual({ x: 77.8, y: 50 });
  expect(coverPosition(wide, screen, [0.1, 0.2])).toEqual({ x: 0, y: 50 });
});

it('crops each photo of a portrait pair by its own focus, and the rest by the default', async () => {
  const urls = ['/a1w600h900', '/a2w600h900', '/a3w600h900', '/w1600h1200'];

  // Each half is 632 by 800, so a 600 by 900 portrait covers at 632 by 948.
  const { clock, front } = start(urls, 'fill', 'album', Math.random, [
    [0.5, 0.5],
    [0.5, 0.45],
  ]);

  await settle();
  expect(front()?.photos.map((photo) => photo.style.objectPosition)).toEqual([
    '50% 50%',
    '50% 18%',
  ]);

  clock.run(8000);
  await settle();
  clock.run(8000);
  await settle();
  expect(front()?.photos[0].src).toBe('/w1600h1200');
  expect(front()?.photos[0].style.objectPosition).toBe('50% 0%');
});

it('crossfades from photo to photo and keeps one loaded once each fade ends', async () => {
  const { clock, shown, loaded, front } = start(['/a', '/b', '/c']);

  await settle();
  expect(shown()).toEqual(['/a']);
  expect(front()?.photos[0].classList.contains('is-cover')).toBe(true);
  clock.run(FADE_MS + 100);
  expect(loaded()).toBe(1);

  for (const next of ['/b', '/c', '/a']) {
    clock.run(8000);
    await settle();
    expect(shown()).toEqual([next]);
    expect(loaded()).toBeLessThanOrEqual(2);
    clock.run(FADE_MS + 100);
    expect(loaded()).toBe(1);
  }
});

it('shows two portrait photos in a row side by side, as one slide', async () => {
  const urls = ['/p1w600h800', '/p2w600h900', '/landscape', '/p3w600h800', '/w1600h1200'];
  const { clock, shown, front } = start(urls);

  await settle();
  expect(shown()).toEqual(['/p1w600h800', '/p2w600h900']);
  expect(front()?.classList.contains('is-pair')).toBe(true);

  // The pair counts as one slide: the next one is the landscape after it.
  clock.run(8000);
  await settle();
  expect(shown()).toEqual(['/landscape']);
  expect(front()?.classList.contains('is-pair')).toBe(false);

  // A portrait followed by a landscape shows alone, whole on the ground.
  clock.run(8000);
  await settle();
  expect(shown()).toEqual(['/p3w600h800']);
  expect(front()?.photos[0].classList.contains('is-contain')).toBe(true);
});

it('changes slide on a swipe, back and forth, and restarts the timer', async () => {
  // A list of its own: a slideshow on the same list goes on from where the last one was.
  const { clock, show, shown } = start(['/s1', '/s2', '/s3']);

  await settle();
  show.next();
  await settle();
  expect(shown()).toEqual(['/s2']);
  expect(clock.queue.filter(({ ms }) => ms === 8000)).toHaveLength(1);

  show.previous();
  await settle();
  expect(shown()).toEqual(['/s1']);

  // Before the first there is nothing shown, so the album's order goes back one.
  show.previous();
  await settle();
  expect(shown()).toEqual(['/s3']);
  expect(clock.queue.filter(({ ms }) => ms === 8000)).toHaveLength(1);
});

it('stays on its photo while paused, a swipe still changing it', async () => {
  const { clock, show, shown } = start(
    ['/q1', '/q2', '/q3'],
    'fit',
    'album',
    Math.random,
    [],
    true,
  );

  await settle();
  expect(shown()).toEqual(['/q1']);
  expect(clock.queue.filter(({ ms }) => ms === 8000)).toHaveLength(0);

  show.next();
  await settle();
  expect(shown()).toEqual(['/q2']);
  expect(clock.queue.filter(({ ms }) => ms === 8000)).toHaveLength(0);
});

it('moves on past a photo that fails while paused, then holds the one it shows', async () => {
  const { clock, shown } = start(
    ['/broken', '/fine', '/after'],
    'fit',
    'album',
    Math.random,
    [],
    true,
  );

  await settle();
  expect(shown()).toEqual([]);

  clock.run(8000);
  await settle();
  expect(shown()).toEqual(['/fine']);
  expect(clock.queue.filter(({ ms }) => ms === 8000)).toHaveLength(0);
});

it('skips a photo that fails to load and clears everything on stop', async () => {
  const { clock, show, shown, loaded } = start(['/broken', '/fine']);

  await settle();
  expect(shown()).toEqual([]);
  expect(loaded()).toBe(0);

  clock.run(8000);
  await settle();
  expect(shown()).toEqual(['/fine']);

  show.stop();
  expect(loaded()).toBe(0);
  expect(clock.queue).toEqual([]);
});

// A fixed run of random numbers, for a shuffle the test can predict.
const numbers = (...values: number[]) => {
  let index = 0;

  return () => values[index++ % values.length] ?? 0;
};

it('goes back to the photo actually shown before, in a shuffle', async () => {
  const urls = ['/r1', '/r2', '/r3', '/r4', '/r5'];
  const { show, shown } = start(urls, 'fit', 'shuffle', numbers(0.9, 0.1, 0.5, 0.3));
  const seen: string[] = [];

  await settle();
  seen.push(...shown());

  for (let step = 0; step < 3; step++) {
    show.next();
    await settle();
    seen.push(...shown());
  }

  expect(new Set(seen).size).toBe(4);

  for (const before of seen.slice(0, -1).reverse()) {
    show.previous();
    await settle();
    expect(shown()).toEqual([before]);
  }
});

it('pairs two portraits in a row in any order', async () => {
  const urls = ['/q1w600h800', '/q2w600h800', '/q3w600h800', '/q4w600h800'];
  const { shown, front } = start(urls, 'fit', 'random', numbers(0.2, 0.7, 0.4));

  await settle();
  expect(shown()).toHaveLength(2);
  expect(new Set(shown()).size).toBe(2);
  expect(front()?.classList.contains('is-pair')).toBe(true);
});

it('shows only a decoded photo, keeping the current one up past one that fails', async () => {
  const { clock, slides, front, shown } = start(['/a', '/broken', '/c']);

  await settle();
  expect(shown()).toEqual(['/a']);

  const visible = () =>
    slides
      .filter((slide) => slide.classList.contains('is-front'))
      .flatMap((slide) => slide.photos.filter((photo) => photo.src));

  // Every photo on the front layer is ready to paint.
  expect(visible().every((photo) => photo.classList.contains('is-ready'))).toBe(true);

  clock.run(8000);
  await settle();
  // The broken one never took the front; the layer that tried it is hidden and empty.
  expect(shown()).toEqual(['/a']);
  expect(slides.find((slide) => slide !== front())?.classList.contains('is-gone')).toBe(true);
  expect(
    slides.flatMap((slide) => slide.photos).some((photo) => photo.src.includes('broken')),
  ).toBe(false);

  // It goes on to the next.
  clock.run(8000);
  await settle();
  expect(shown()).toEqual(['/c']);
  expect(front()?.classList.contains('is-gone')).toBe(false);
  expect(visible().every((photo) => photo.classList.contains('is-ready'))).toBe(true);
});

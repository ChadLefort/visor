import { afterEach, beforeEach, expect, it, vi } from 'bun:test';

import { FRAME_SLIDESHOW } from '@visor/frame-shared/wire/frame';

import { settle } from '../testing/settle.fixture';
import type { Focus } from './photo-fit';
import { runSlideshow } from './slideshow';
import type { Slide, Slideshow } from './slideshow';

class FakeClasses {
  readonly names = new Set<string>();
  add = (...names: string[]) => names.forEach((name) => this.names.add(name));
  remove = (...names: string[]) => names.forEach((name) => this.names.delete(name));
  contains = (name: string) => this.names.has(name);
}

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

const running: Slideshow[] = [];

beforeEach(() => vi.useFakeTimers());

afterEach(() => {
  for (const show of running.splice(0)) show.stop();

  vi.useRealTimers();
});

const pass = async (ms: number) => {
  vi.advanceTimersByTime(ms);
  await settle();
};

const start = (
  urls: string[],
  fit: 'fit' | 'fill' = 'fit',
  order: 'album' | 'shuffle' = 'album',
  focus: (Focus | undefined)[] = [],
  paused = false,
) => {
  const slides = [slide(), slide()] as const;

  const show = runSlideshow({
    slides,
    urls,
    focus,
    ms: 8000,
    fit,
    order,
    paused,
    box: () => ({ width: 1280, height: 800 }),
    preload: (url) => Promise.resolve(!url.includes('broken')),
  });

  running.push(show);

  const front = () => slides.find((one) => one.classList.contains('is-front'));
  const shown = () => (front()?.photos ?? []).map((photo) => photo.src).filter(Boolean);
  const loaded = () => slides.flatMap((one) => one.photos).filter((photo) => photo.src).length;

  return { slides, show, front, shown, loaded };
};

it('crops each photo of a portrait pair by its own focus, and the rest by the default', async () => {
  const urls = ['/a1w600h900', '/a2w600h900', '/a3w600h900', '/w1600h1200'];

  const { front } = start(urls, 'fill', 'album', [
    [0.5, 0.5],
    [0.5, 0.45],
  ]);

  await settle();
  expect(front()?.photos.map((photo) => photo.style.objectPosition)).toEqual([
    '50% 50%',
    '50% 18%',
  ]);

  await pass(8000);
  await pass(8000);
  expect(front()?.photos[0].src).toBe('/w1600h1200');
  expect(front()?.photos[0].style.objectPosition).toBe('50% 0%');
});

it('crossfades from photo to photo and keeps one loaded once each fade ends', async () => {
  const { shown, loaded, front } = start(['/a', '/b', '/c']);

  await settle();
  expect(shown()).toEqual(['/a']);
  expect(front()?.photos[0].classList.contains('is-cover')).toBe(true);
  vi.advanceTimersByTime(FRAME_SLIDESHOW.fadeMs + 100);
  expect(loaded()).toBe(1);

  for (const next of ['/b', '/c', '/a']) {
    await pass(8000 - FRAME_SLIDESHOW.fadeMs - 100);
    expect(shown()).toEqual([next]);
    expect(loaded()).toBeLessThanOrEqual(2);
    vi.advanceTimersByTime(FRAME_SLIDESHOW.fadeMs + 100);
    expect(loaded()).toBe(1);
  }
});

it('shows two portrait photos in a row side by side, as one slide', async () => {
  const urls = ['/p1w600h800', '/p2w600h900', '/landscape', '/p3w600h800', '/w1600h1200'];
  const { shown, front } = start(urls);

  await settle();
  expect(shown()).toEqual(['/p1w600h800', '/p2w600h900']);
  expect(front()?.classList.contains('is-pair')).toBe(true);

  await pass(8000);
  expect(shown()).toEqual(['/landscape']);
  expect(front()?.classList.contains('is-pair')).toBe(false);

  await pass(8000);
  expect(shown()).toEqual(['/p3w600h800']);
  expect(front()?.photos[0].classList.contains('is-contain')).toBe(true);
});

it('changes slide on a swipe, back and forth, and restarts the timer', async () => {
  // A list of its own: a slideshow on the same list goes on from where the last one was.
  const { show, shown } = start(['/s1', '/s2', '/s3']);

  await settle();
  await pass(5000);
  show.next();
  await settle();
  expect(shown()).toEqual(['/s2']);

  await pass(7999);
  expect(shown()).toEqual(['/s2']);

  show.previous();
  await settle();
  expect(shown()).toEqual(['/s1']);

  await pass(7999);
  expect(shown()).toEqual(['/s1']);

  show.previous();
  await settle();
  expect(shown()).toEqual(['/s3']);
});

it('stays on its photo while paused, a swipe still changing it', async () => {
  const { show, shown } = start(['/q1', '/q2', '/q3'], 'fit', 'album', [], true);

  await settle();
  await pass(8000);
  expect(shown()).toEqual(['/q1']);

  show.next();
  await pass(8000);
  expect(shown()).toEqual(['/q2']);
});

it('moves on past a photo that fails while paused, then holds the one it shows', async () => {
  const { shown } = start(['/broken', '/fine', '/after'], 'fit', 'album', [], true);

  await settle();
  expect(shown()).toEqual([]);

  await pass(8000);
  expect(shown()).toEqual(['/fine']);

  await pass(8000);
  expect(shown()).toEqual(['/fine']);
});

it('skips a photo that fails to load and clears everything on stop', async () => {
  const { show, shown, loaded } = start(['/broken', '/fine']);

  await settle();
  expect(shown()).toEqual([]);
  expect(loaded()).toBe(0);

  await pass(8000);
  expect(shown()).toEqual(['/fine']);

  show.stop();
  expect(loaded()).toBe(0);

  await pass(8000);
  expect(loaded()).toBe(0);
});

it('goes back to the photo actually shown before, in a shuffle', async () => {
  const urls = ['/r1', '/r2', '/r3', '/r4', '/r5'];
  const { show, shown } = start(urls, 'fit', 'shuffle');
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
  const { shown, front } = start(urls, 'fit', 'shuffle');

  await settle();
  expect(shown()).toHaveLength(2);
  expect(new Set(shown()).size).toBe(2);
  expect(front()?.classList.contains('is-pair')).toBe(true);
});

it('shows only a decoded photo, keeping the current one up past one that fails', async () => {
  const { slides, front, shown } = start(['/a', '/broken', '/c']);

  await settle();
  expect(shown()).toEqual(['/a']);

  const visible = () =>
    slides
      .filter((slide) => slide.classList.contains('is-front'))
      .flatMap((slide) => slide.photos.filter((photo) => photo.src));

  expect(visible().every((photo) => photo.classList.contains('is-ready'))).toBe(true);

  await pass(8000);
  expect(shown()).toEqual(['/a']);
  expect(slides.find((slide) => slide !== front())?.classList.contains('is-gone')).toBe(true);
  expect(
    slides.flatMap((slide) => slide.photos).some((photo) => photo.src.includes('broken')),
  ).toBe(false);

  await pass(8000);
  expect(shown()).toEqual(['/c']);
  expect(front()?.classList.contains('is-gone')).toBe(false);
  expect(visible().every((photo) => photo.classList.contains('is-ready'))).toBe(true);
});

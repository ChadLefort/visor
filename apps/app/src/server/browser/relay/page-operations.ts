import type { PaneResponse } from '@visor/shared/browser-pane-relay';

import {
  capture,
  mutate,
  navigatePage,
  pages,
  safeUrl,
  type Scope,
  SCREENSHOT_BYTES,
  SNAPSHOT_BYTES,
  snapshotPage,
  withPage,
} from '@/server/browser/page';
import { sizedScreenshot } from '@/server/images/screenshot';

// Under the snapshot reply's limit, leaving room for its JSON.
const MAX_SNAPSHOT_CHARS = 512 * 1024;

// The shrunk screenshot's base64, under the screenshot reply's limit.
const MAX_IMAGE_CHARS = 1_280_000;

/** A reply that won't fit the link's limit for it. */
export class ReplyTooLarge extends Error {}

const textOf = ({ output }: { output: { text: string }[] }) =>
  output.map((item) => item.text).join('\n');

// What a click or a fill did, which the tools hand the model as a JSON string.
const outcomeOf = (result: { output: { text: string }[] }) => {
  const outcome: unknown = JSON.parse(textOf(result));

  return typeof outcome === 'string' ? outcome : textOf(result);
};

/** The page tools' steps, run for a linked instance on one of its own panes here. */
export const listPages = async (
  scope: Scope,
  signal: AbortSignal,
): Promise<PaneResponse<'list'>> => ({
  pages: (await pages(scope.config, signal)).map((page) => ({
    screen: page.id,
    url: safeUrl(page.url),
  })),
});

export const navigateScreen = async (
  scope: Scope,
  screen: string,
  url: string,
  signal: AbortSignal,
): Promise<PaneResponse<'navigate'>> => {
  scope.observations.delete(screen);

  return { text: await navigatePage(scope.config, screen, url, signal) };
};

export const snapshotScreen = async (
  scope: Scope,
  screen: string,
  options: { interactive?: boolean; within?: string; changes?: boolean },
  signal: AbortSignal,
): Promise<PaneResponse<'snapshot'>> => {
  const text = textOf(
    await withPage(
      scope.config,
      screen,
      signal,
      (cdp, current) => snapshotPage(scope, screen, cdp, current, options),
      SNAPSHOT_BYTES,
    ),
  );

  if (text.length > MAX_SNAPSHOT_CHARS) throw new ReplyTooLarge();

  return { text };
};

// Shrunk here to what a model takes and the link carries, as a PNG or, when that won't fit, a JPEG.
export const screenshotScreen = async (
  scope: Scope,
  screen: string,
  signal: AbortSignal,
): Promise<PaneResponse<'screenshot'>> => {
  const data = await withPage(scope.config, screen, signal, capture, SCREENSHOT_BYTES);
  const { result, size } = await sizedScreenshot(data, 'Chrome', MAX_IMAGE_CHARS);
  const image = result.output?.[0];

  if (result.isError || image?.type !== 'image' || !size)
    throw new Error('Chrome returned an unreadable screenshot.');

  if (image.mimeType !== 'image/png' && image.mimeType !== 'image/jpeg')
    throw new Error('Chrome returned a screenshot of an unexpected type.');

  if (image.data.length > MAX_IMAGE_CHARS) throw new ReplyTooLarge();

  return { image: image.data, mimeType: image.mimeType, width: size.width, height: size.height };
};

export const clickScreen = async (
  scope: Scope,
  screen: string,
  node: string,
  signal: AbortSignal,
): Promise<PaneResponse<'click'>> => ({
  text: outcomeOf(await mutate(scope, screen, node, 'click', '', signal)),
});

export const typeScreen = async (
  scope: Scope,
  screen: string,
  node: string,
  text: string,
  signal: AbortSignal,
): Promise<PaneResponse<'type'>> => ({
  text: outcomeOf(await mutate(scope, screen, node, 'fill', text, signal)),
});

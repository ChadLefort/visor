import { mutate } from '~/server/browser/act';
import {
  capture,
  navigatePage,
  pages,
  safeUrl,
  SCREENSHOT_BYTES,
  snapshotBytes,
  snapshotPage,
  withPage,
} from '~/server/browser/page';
import type { Scope } from '~/server/browser/page';
import { replyTooLarge } from '~/server/browser/refusal';
import { sizedScreenshot } from '~/server/images/screenshot';

import { PANE_IMAGE_CHARS, PANE_SNAPSHOT_CHARS, SCREENSHOT_TYPES } from './pane-relay';
import type { PaneRequest, PaneResponse } from './pane-relay';

export const listPages = async (
  scope: Scope,
  _input: PaneRequest<'list'>,
  signal: AbortSignal,
): Promise<PaneResponse<'list'>> => ({
  pages: (await pages(scope.config, signal)).map((page) => ({
    screen: page.id,
    url: safeUrl(page.url),
  })),
});

export const navigateScreen = async (
  scope: Scope,
  { screen, url }: PaneRequest<'navigate'>,
  signal: AbortSignal,
): Promise<PaneResponse<'navigate'>> => ({
  text: await navigatePage(scope, screen, url, signal),
});

export const snapshotScreen = async (
  scope: Scope,
  { screen, ...options }: PaneRequest<'snapshot'>,
  signal: AbortSignal,
): Promise<PaneResponse<'snapshot'>> => {
  const text = await withPage(
    scope.config,
    screen,
    signal,
    (cdp) => snapshotPage(scope, screen, cdp, options),
    snapshotBytes(options.waitFor),
  );

  if (text.length > PANE_SNAPSHOT_CHARS) throw replyTooLarge();

  return { text };
};

export const screenshotScreen = async (
  scope: Scope,
  { screen, node, detail }: PaneRequest<'screenshot'>,
  signal: AbortSignal,
): Promise<PaneResponse<'screenshot'>> => {
  const shot = await withPage(
    scope.config,
    screen,
    signal,
    (cdp) => capture(scope, screen, cdp, { node, detail }),
    SCREENSHOT_BYTES,
  );

  const { result, size } = await sizedScreenshot(shot.data, 'Chrome', {
    maxBytes: PANE_IMAGE_CHARS,
    size: shot.size,
  });

  const image = result.output?.[0];

  if (result.isError || image?.type !== 'image' || !size) {
    throw new Error('Chrome returned an unreadable screenshot.');
  }

  const mimeType = SCREENSHOT_TYPES.find((type) => type === image.mimeType);

  if (!mimeType) throw new Error('Chrome returned a screenshot of an unexpected type.');

  if (image.data.length > PANE_IMAGE_CHARS) throw replyTooLarge();

  return {
    image: image.data,
    mimeType,
    width: size.width,
    height: size.height,
    ...(shot.note ? { note: shot.note } : {}),
  };
};

export const clickScreen = async (
  scope: Scope,
  { screen, node, accept, report }: PaneRequest<'click'>,
  signal: AbortSignal,
): Promise<PaneResponse<'click'>> => ({
  text: await mutate(scope, screen, node, 'click', '', signal, { accept, report }),
});

export const typeScreen = async (
  scope: Scope,
  { screen, node, text, report }: PaneRequest<'type'>,
  signal: AbortSignal,
): Promise<PaneResponse<'type'>> => ({
  text: await mutate(scope, screen, node, 'fill', text, signal, { report }),
});

export const hoverScreen = async (
  scope: Scope,
  { screen, node, report }: PaneRequest<'hover'>,
  signal: AbortSignal,
): Promise<PaneResponse<'hover'>> => ({
  text: await mutate(scope, screen, node, 'hover', '', signal, { report }),
});

export const chooseScreen = async (
  scope: Scope,
  { screen, node, text, report }: PaneRequest<'choose'>,
  signal: AbortSignal,
): Promise<PaneResponse<'choose'>> => ({
  text: await mutate(scope, screen, node, 'choose', text, signal, { report }),
});

export const pressScreen = async (
  scope: Scope,
  { screen, node, keys, accept, report }: PaneRequest<'press'>,
  signal: AbortSignal,
): Promise<PaneResponse<'press'>> => ({
  text: await mutate(scope, screen, node, 'press', keys, signal, { accept, report }),
});

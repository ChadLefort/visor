import {
  captureOrigin,
  capturePageUrl,
  EXTENSION_LIMITS,
  EXTENSION_PICK_LIMITS,
  ExtensionPickSchema,
} from '@visor/shared/browser/browser-extension';
import * as z from 'zod/mini';

import type { Binding } from '../protocol';
import { cropElementImage } from './crop';
import type { PickerResult } from './picker-result';
import { sameViewport } from './viewport';
import type { Viewport } from './viewport';

export const pageSnapshot = (expectedOrigin: string, titleLimit: number) => {
  if (window !== window.top || location.origin !== expectedOrigin) {
    throw new Error('The source origin changed.');
  }

  return {
    url: location.href,
    title: document.title.slice(0, titleLimit),
    width: window.innerWidth,
    height: window.innerHeight,
    scrollX: window.scrollX,
    scrollY: window.scrollY,
    visible: document.visibilityState === 'visible',
  };
};

const SnapshotSchema = z.object({
  url: z.string().check(z.maxLength(EXTENSION_PICK_LIMITS.url)),
  title: ExtensionPickSchema.shape.title,
  width: ExtensionPickSchema.shape.size.shape.width,
  height: ExtensionPickSchema.shape.size.shape.height,
  scrollX: z.number(),
  scrollY: z.number(),
  visible: z.literal(true),
});

type CaptureOptions = {
  assertAuthority: () => void;
  selection?: NonNullable<PickerResult['result']>;
  documentId?: string;
  viewport?: Viewport;
};

export const createCapture = (api: Pick<typeof chrome, 'tabs' | 'scripting'>) => {
  const tabEpochs = new Map<number, number>();
  const windowEpochs = new Map<number, number>();
  const updated = (tabId: number) => tabEpochs.set(tabId, (tabEpochs.get(tabId) ?? 0) + 1);

  const activated = (windowId: number) =>
    windowEpochs.set(windowId, (windowEpochs.get(windowId) ?? 0) + 1);

  const epoch = (tabId: number, windowId: number) =>
    `${tabEpochs.get(tabId) ?? 0}:${windowEpochs.get(windowId) ?? 0}`;

  const snapshot = async (binding: Binding, assertAuthority: () => void, documentId?: string) => {
    assertAuthority();

    const tab = await api.tabs.get(binding.tabId);

    assertAuthority();

    const active = await api.tabs.query({ active: true, windowId: tab.windowId });

    assertAuthority();

    if (
      !tab.active ||
      active.length !== 1 ||
      active[0]?.id !== binding.tabId ||
      tab.pendingUrl ||
      !tab.url ||
      captureOrigin(tab.url) !== binding.sourceOrigin
    ) {
      throw new Error('Keep the connected source tab active and try again.');
    }

    const results = await api.scripting.executeScript({
      target: documentId
        ? { tabId: binding.tabId, documentIds: [documentId] }
        : { tabId: binding.tabId, frameIds: [0] },
      world: 'ISOLATED',
      func: pageSnapshot,
      args: [binding.sourceOrigin, EXTENSION_LIMITS.title],
    });

    assertAuthority();

    const result = results[0];
    const data = SnapshotSchema.parse(result?.result);

    if (
      results.length !== 1 ||
      result?.frameId !== 0 ||
      !result.documentId ||
      (documentId && result.documentId !== documentId) ||
      captureOrigin(data.url) !== binding.sourceOrigin ||
      data.url !== tab.url
    ) {
      throw new Error('The source document changed. Try again.');
    }

    return { ...data, documentId: result.documentId, windowId: tab.windowId };
  };

  const capture = async (
    binding: Binding,
    { selection, documentId, viewport, assertAuthority }: CaptureOptions,
  ) => {
    assertAuthority();

    const tab = await api.tabs.get(binding.tabId);

    assertAuthority();

    const start = epoch(binding.tabId, tab.windowId);
    const before = await snapshot(binding, assertAuthority, documentId);

    assertAuthority();

    if (viewport && !sameViewport(viewport, before)) {
      throw new Error('The page moved before capture. Try again.');
    }

    if (selection && !sameViewport(selection.viewport, before)) {
      throw new Error('The page moved after selection. Pick the element again.');
    }

    if (epoch(binding.tabId, tab.windowId) !== start) {
      throw new Error('The source tab changed before capture. Try again.');
    }

    const image = await api.tabs.captureVisibleTab(before.windowId, { format: 'png' });

    assertAuthority();

    if (!image.startsWith('data:image/png;base64,')) {
      throw new Error('Chrome did not return a PNG screenshot.');
    }

    const pixels = image.slice('data:image/png;base64,'.length);
    const cropped = selection ? await cropElementImage(pixels, before, selection.box) : undefined;
    const after = await snapshot(binding, assertAuthority, before.documentId);

    assertAuthority();

    if (
      epoch(binding.tabId, tab.windowId) !== start ||
      before.windowId !== after.windowId ||
      before.url !== after.url ||
      !sameViewport(before, after)
    ) {
      throw new Error('The source tab changed during capture. Nothing was imported.');
    }

    return ExtensionPickSchema.parse({
      kind: selection ? 'element' : 'view',
      url: capturePageUrl(before.url),
      title: before.title,
      image: cropped?.image ?? pixels,
      size: cropped?.size ?? { width: before.width, height: before.height },
      ...(selection && cropped ? { box: cropped.box, element: selection.element } : {}),
    });
  };

  return {
    capture,
    snapshot,
    updated,
    activated,
    tabClosed: (tabId: number) => tabEpochs.delete(tabId),
    windowClosed: (windowId: number) => windowEpochs.delete(windowId),
    epoch,
  };
};

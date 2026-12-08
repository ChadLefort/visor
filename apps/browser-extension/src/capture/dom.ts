declare global {
  interface Window {
    __visorDomCapture?: {
      visible: (element: Element) => boolean;
      textVisible: (node: Text, limit: number) => boolean;
    };
  }
}

// Chrome serializes this function without its imports into the isolated world.
export const installDomCapture = () => {
  const bounds = (element: Element) => {
    let left = 0;
    let top = 0;
    let right = innerWidth;
    let bottom = innerHeight;
    let current: Element | null = element;
    let depth = 0;

    while (current && depth++ < 64) {
      const style = getComputedStyle(current);

      if (
        style.display === 'none' ||
        style.visibility !== 'visible' ||
        style.opacity !== '1' ||
        style.clipPath !== 'none' ||
        // oxlint-disable-next-line typescript/no-deprecated -- pages still hide text with the legacy clip: rect(0 0 0 0)
        style.clip !== 'auto' ||
        style.maskImage !== 'none' ||
        style.filter !== 'none' ||
        style.contentVisibility === 'hidden'
      ) {
        return null;
      }

      if (current !== document.documentElement) {
        const rect = current.getBoundingClientRect();
        const paint = /paint|strict|content/.test(style.contain);

        if (style.overflowX !== 'visible' || paint) {
          left = Math.max(left, rect.left + current.clientLeft);
          right = Math.min(right, rect.right, rect.left + current.clientLeft + current.clientWidth);
        }

        if (style.overflowY !== 'visible' || paint) {
          top = Math.max(top, rect.top + current.clientTop);
          bottom = Math.min(
            bottom,
            rect.bottom,
            rect.top + current.clientTop + current.clientHeight,
          );
        }
      }

      current = current.parentElement;
    }

    return current || left >= right || top >= bottom ? null : { left, top, right, bottom };
  };

  const visible = (element: Element) => {
    const clip = bounds(element);

    return (
      clip !== null &&
      Array.from(element.getClientRects()).some(
        (rect) =>
          rect.width > 0 &&
          rect.height > 0 &&
          rect.right > clip.left &&
          rect.bottom > clip.top &&
          rect.left < clip.right &&
          rect.top < clip.bottom,
      )
    );
  };

  const textVisible = (node: Text, limit: number) => {
    const clip = node.parentElement ? bounds(node.parentElement) : null;

    if (!clip) return false;

    const range = document.createRange();

    range.setStart(node, 0);
    range.setEnd(node, Math.min(node.length, limit));

    const rects = Array.from(range.getClientRects()).filter(
      (rect) => rect.width > 0 && rect.height > 0,
    );

    return (
      rects.length > 0 &&
      rects.every(
        (rect) =>
          rect.left >= clip.left &&
          rect.top >= clip.top &&
          rect.right <= clip.right &&
          rect.bottom <= clip.bottom,
      )
    );
  };

  window.__visorDomCapture = { visible, textVisible };
};

export const topFrameResult = <T>(
  results: chrome.scripting.InjectionResult<T>[],
  documentId?: string,
) => {
  const [result] = results;

  if (
    results.length !== 1 ||
    result?.frameId !== 0 ||
    !result.documentId ||
    (documentId && result.documentId !== documentId)
  ) {
    throw new Error('The source document changed. Try again.');
  }

  return result;
};

export const prepareDomCapture = async (
  api: Pick<typeof chrome, 'scripting'>,
  tabId: number,
  documentId?: string,
) => {
  const results = await api.scripting.executeScript({
    target: documentId ? { tabId, documentIds: [documentId] } : { tabId, frameIds: [0] },
    world: 'ISOLATED',
    func: installDomCapture,
  });

  return topFrameResult(results, documentId).documentId;
};

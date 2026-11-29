type ClipBounds = { left: number; top: number; right: number; bottom: number };

declare global {
  interface Window {
    __visorDomCapture?: { bounds: (element: Element) => ClipBounds | null };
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

  window.__visorDomCapture = { bounds };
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

  const result = results[0];

  if (
    results.length !== 1 ||
    result?.frameId !== 0 ||
    !result.documentId ||
    (documentId && result.documentId !== documentId)
  ) {
    throw new Error('The source document changed.');
  }

  return result.documentId;
};

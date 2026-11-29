const STAGE = { width: 1280, height: 800 } as const;

const KIOSK_KEY = 'visor-frame-kiosk';

export const isKiosk = (userAgent = navigator.userAgent) => {
  if (userAgent.includes('; wv)')) return true;

  try {
    return localStorage.getItem(KIOSK_KEY) === '1';
  } catch {
    return false;
  }
};

export const markKiosk = () => {
  try {
    localStorage.setItem(KIOSK_KEY, '1');
  } catch {
    // Without storage, the user agent still tells a kiosk.
  }
};

export const stageFit = (width: number, height: number) => {
  const scale = Math.min(width / STAGE.width, height / STAGE.height);

  return {
    scale,
    x: Math.round((width - STAGE.width * scale) / 2),
    y: Math.round((height - STAGE.height * scale) / 2),
  };
};

/**
 * Keeps the stage fitted to the window, for the page in a browser of any size. On the frame,
 * exactly 1280 by 800, it does nothing, so the WebView never composites a transform.
 */
export const fitStage = (element: HTMLElement) => {
  const fit = () => {
    const { scale, x, y } = stageFit(window.innerWidth, window.innerHeight);

    element.style.transform =
      scale === 1 && x === 0 && y === 0 ? '' : `translate(${x}px, ${y}px) scale(${scale})`;
  };

  fit();
  window.addEventListener('resize', fit);
};

export const fullScreenOnTap = () => {
  if (isKiosk() || !document.fullscreenEnabled) return;

  document.addEventListener(
    'pointerdown',
    () => void document.documentElement.requestFullscreen?.().catch(() => undefined),
    { once: true },
  );
};

/** A PNG header claiming `width` by `height` pixels, which the mocked graphics decode to. */
export const screenshotFixture = (width = 1600, height = 1200) => {
  const bytes = new Uint8Array(24);

  bytes.set([137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 13, 73, 72, 68, 82]);

  const header = new DataView(bytes.buffer);

  header.setUint32(16, width);
  header.setUint32(20, height);

  return btoa(String.fromCharCode(...bytes));
};

export const mockCropGraphics = () => {
  const originalBitmap = Object.getOwnPropertyDescriptor(globalThis, 'createImageBitmap');
  const originalCanvas = Object.getOwnPropertyDescriptor(globalThis, 'OffscreenCanvas');

  const state = {
    decoded: 0,
    closed: 0,
    /** Each canvas made, at its size. */
    canvases: [] as { width: number; height: number }[],
    /** What each drawImage took from the bitmap, as `[x, y, width, height]`, and where it put it. */
    draws: [] as number[][],
    onDecode: async () => {},
    onEncode: async () => {},
    onBuffer: async () => {},
  };

  class Canvas {
    constructor(width: number, height: number) {
      state.canvases.push({ width, height });
    }

    getContext() {
      return {
        drawImage: (_bitmap: unknown, ...area: number[]) => {
          state.draws.push(area);
        },
      };
    }

    async convertToBlob() {
      await state.onEncode();

      const blob = new Blob(
        [Uint8Array.from(atob(screenshotFixture()), (character) => character.charCodeAt(0))],
        { type: 'image/png' },
      );

      const arrayBuffer = blob.arrayBuffer.bind(blob);

      blob.arrayBuffer = async () => {
        await state.onBuffer();

        return arrayBuffer();
      };

      return blob;
    }
  }

  Object.defineProperty(globalThis, 'OffscreenCanvas', { configurable: true, value: Canvas });
  Object.defineProperty(globalThis, 'createImageBitmap', {
    configurable: true,
    value: async (blob: Blob) => {
      state.decoded++;
      await state.onDecode();

      const header = new DataView(await blob.arrayBuffer());

      return {
        width: header.getUint32(16),
        height: header.getUint32(20),
        close: () => {
          state.closed++;
        },
      };
    },
  });

  return {
    state,
    restore: () => {
      if (originalBitmap) Object.defineProperty(globalThis, 'createImageBitmap', originalBitmap);
      else Reflect.deleteProperty(globalThis, 'createImageBitmap');

      if (originalCanvas) Object.defineProperty(globalThis, 'OffscreenCanvas', originalCanvas);
      else Reflect.deleteProperty(globalThis, 'OffscreenCanvas');
    },
  };
};

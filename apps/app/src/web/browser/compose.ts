import { ONE_DARK } from '@visor/shared/appearance/themes';
import type { BrowserPick } from '@visor/shared/browser-pick';
import { type ImageAttachment, MAX_IMAGE_LENGTH } from '@visor/shared/images/attachments';

import type { Mark } from './picks';

/** One Dark's teal for the picked element, its red for the owner's marks. */
const OUTLINE = ONE_DARK.teal;
const INK = '#f44747';

const loadImage = (data: string) =>
  new Promise<HTMLImageElement>((resolve, reject) => {
    const image = new Image();

    image.addEventListener('load', () => resolve(image), { once: true });
    image.addEventListener('error', () => reject(new Error('The screenshot did not load.')), {
      once: true,
    });
    image.src = `data:image/png;base64,${data}`;
  });

const arrowHead = (context: CanvasRenderingContext2D, from: Mark['points'][0], to: typeof from) => {
  const angle = Math.atan2(to.y - from.y, to.x - from.x);
  const size = 14;

  context.beginPath();
  context.moveTo(to.x, to.y);
  context.lineTo(to.x - size * Math.cos(angle - 0.5), to.y - size * Math.sin(angle - 0.5));
  context.lineTo(to.x - size * Math.cos(angle + 0.5), to.y - size * Math.sin(angle + 0.5));
  context.closePath();
  context.fill();
};

/** Draws one mark, in the screenshot's CSS pixels. */
export const drawMark = (context: CanvasRenderingContext2D, { tool, points }: Mark) => {
  const [first, ...rest] = points;
  const last = rest.at(-1) ?? first;

  if (!first || !last) return;

  context.strokeStyle = INK;
  context.fillStyle = INK;
  context.lineWidth = 3;
  context.lineCap = 'round';
  context.lineJoin = 'round';

  if (tool === 'box') {
    context.strokeRect(first.x, first.y, last.x - first.x, last.y - first.y);

    return;
  }

  context.beginPath();
  context.moveTo(first.x, first.y);

  for (const point of tool === 'arrow' ? [last] : rest) context.lineTo(point.x, point.y);

  context.stroke();

  if (tool === 'arrow') arrowHead(context, first, last);
};

/** The picked element's outline, so it stands out from its margin. */
export const drawOutline = (context: CanvasRenderingContext2D, box: BrowserPick['box']) => {
  if (!box) return;

  context.strokeStyle = OUTLINE;
  context.lineWidth = 2;
  context.setLineDash([6, 4]);
  context.strokeRect(box.x - 1, box.y - 1, box.width + 2, box.height + 2);
  context.setLineDash([]);
};

const render = (image: HTMLImageElement, pick: BrowserPick, marks: Mark[], scale: number) => {
  const canvas = document.createElement('canvas');
  const context = canvas.getContext('2d');

  canvas.width = Math.round(pick.size.width * scale);
  canvas.height = Math.round(pick.size.height * scale);

  if (!context) throw new Error('Drawing is unavailable in this browser.');

  context.drawImage(image, 0, 0, canvas.width, canvas.height);
  context.scale(scale, scale);
  drawOutline(context, pick.box);

  for (const mark of marks) drawMark(context, mark);

  return canvas.toDataURL('image/png').slice('data:image/png;base64,'.length);
};

/**
 * The screenshot with the element outlined and the marks drawn in, at the display's density,
 * scaled down until it fits an attachment.
 */
export const composePick = async (pick: BrowserPick, marks: Mark[]): Promise<ImageAttachment> => {
  const image = await loadImage(pick.image);
  let scale = image.naturalWidth / pick.size.width;
  let data = render(image, pick, marks, scale);

  while (data.length > MAX_IMAGE_LENGTH && scale > 0.25) {
    scale *= 0.75;
    data = render(image, pick, marks, scale);
  }

  return { mimeType: 'image/png', data };
};

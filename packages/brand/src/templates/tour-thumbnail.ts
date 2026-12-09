import { BRAND_COLORS } from '../palette';
import { WORDMARK } from '../wordmark';
import { cursorCss, pageHtml } from './page';

export const THUMBNAIL = { width: 1280, height: 720 };

/**
 * The tour's frame behind the title: `bun run dev:demo`'s TEST-429 in Development with its stages done
 * and the run details hidden, in a 1536 by 864 window scaled to the thumbnail.
 */
export const THUMBNAIL_FILES = { 'tour-frame.jpg': 'packages/brand/src/templates/tour-frame.jpg' };

export const tourThumbnailHtml = () =>
  pageHtml(
    `body {
  display: grid;
  place-items: center;
  width: ${THUMBNAIL.width}px;
  height: ${THUMBNAIL.height}px;
  overflow: hidden;
  background: url('tour-frame.jpg') center / cover;
  box-shadow: inset 0 0 0 ${THUMBNAIL.width}px color-mix(in srgb, ${BRAND_COLORS.ink} 84%, transparent);
  font-family: '${WORDMARK.font}';
}
h1 {
  margin: 0;
  font-size: 76px;
  line-height: 90px;
  font-weight: ${WORDMARK.weight};
  text-align: center;
  color: ${BRAND_COLORS.text};
}
${cursorCss(BRAND_COLORS.accent)}`,
    `<h1>One conversation<br>per item<span class="cursor"></span></h1>`,
  );

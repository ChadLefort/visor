import { BRAND_COLORS } from '../palette';
import { WORDMARK } from '../wordmark';
import { FONT_FACE } from './fonts';

export const THUMBNAIL = { width: 1280, height: 720 };

/**
 * The tour's frame behind the title: `bun run dev:demo`'s TEST-429 in Development with its stages done
 * and the run details hidden, in a 1536 by 864 window scaled to the thumbnail.
 */
export const THUMBNAIL_FILES = { 'tour-frame.jpg': 'packages/brand/src/templates/tour-frame.jpg' };

/**
 * The tour video's thumbnail, as the video opens: its title typed over the app, dimmed to the
 * banner's ink so the words read.
 */
export const tourThumbnailHtml = () => `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<style>
${FONT_FACE}
html, body { margin: 0; }
body {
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
.cursor {
  display: inline-block;
  width: 0.55em;
  height: 0.95em;
  margin-left: 0.08em;
  vertical-align: -0.1em;
  background: ${BRAND_COLORS.accent};
}
</style>
</head>
<body>
<h1>One conversation<br>drives everything<span class="cursor"></span></h1>
</body>
</html>
`;

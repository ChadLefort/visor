import { ONE_DARK } from '@visor/shared/appearance/themes';

import { sentinelPng } from '../dither/sentinel.node';
import { WORDMARK } from '../wordmark';
import { canvasCss, pageHtml } from './page';

export const THUMBNAIL = { width: 1280, height: 720 };

export const INTRO_FILES = { 'photo.webp': 'packages/brand/src/templates/intro-photo.webp' };

const DOT = 4;

type Eye = Parameters<typeof sentinelPng>[0]['eye'];

const thumbnail = (eye: Eye, css: string, body: string) => {
  const png = sentinelPng({
    columns: THUMBNAIL.width / DOT,
    rows: THUMBNAIL.height / DOT,
    eye,
  });

  return pageHtml(
    `${canvasCss(THUMBNAIL, ONE_DARK.bg)}
.sentinel {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  image-rendering: pixelated;
}
.words { position: absolute; color: ${ONE_DARK.text}; }
p { margin: 0; }
h1 {
  margin: 0 0 0 -0.05em;
  line-height: 1.1;
  font-weight: ${WORDMARK.weight};
  letter-spacing: 0.08em;
}
${css}`,
    `<img class="sentinel" alt="" src="data:image/png;base64,${Buffer.from(png).toString('base64')}">
${body}`,
  );
};

const tinted = (share: number) =>
  `color-mix(in srgb, ${ONE_DARK.accent} ${share}%, ${ONE_DARK.bg})`;

export const tourThumbnailHtml = () =>
  thumbnail(
    { x: 277, y: 57, radius: 80, gaze: { x: -0.5, y: 0.45 } },
    `.words { left: 72px; bottom: 104px; }
h1 { font-size: 200px; }
p { display: flex; gap: 0.5em; align-items: center; margin-top: 22px; font-size: 38px; }
.splits { display: flex; gap: 6px; font-weight: 700; }
.splits span {
  padding: 5px 0.42em;
  background: ${tinted(17)};
  border: 1.5px solid ${tinted(45)};
  border-radius: 8px;
}
.splits span:first-child { color: ${ONE_DARK.bg}; background: ${ONE_DARK.accent}; border-color: ${ONE_DARK.accent}; }`,
    `<div class="words">
<h1>${WORDMARK.text}</h1>
<p>work with your agents <span class="splits"><span>side</span><span>by</span><span>side</span></span></p>
</div>`,
  );

export const introThumbnailHtml = () =>
  thumbnail(
    { x: 272, y: 37, radius: 58, gaze: { x: -0.95, y: 0.3 } },
    `.photo { position: absolute; top: 0; left: 0; }
.words { left: 716px; bottom: 82px; }
h1 { font-size: 158px; }
p { font-size: 50px; }`,
    `<img class="photo" alt="" src="photo.webp">
<div class="words">
<p>why i built</p>
<h1>${WORDMARK.text}</h1>
</div>`,
  );

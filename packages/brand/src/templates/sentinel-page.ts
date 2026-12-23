import { onAccent, ONE_DARK } from '@visor/shared/appearance/themes';
import type { Palette } from '@visor/shared/appearance/themes';

import { sentinelUrl } from '../dither/sentinel.node';
import { WORDMARK } from '../wordmark';
import { canvasCss, pageHtml } from './page';

interface Page {
  size: { width: number; height: number };
  dot?: number;
  eye: Parameters<typeof sentinelUrl>[0]['eye'];
  css: string;
  body: string;
  palette?: Palette;
}

export const tinted = ({ accent, bg }: Palette, share: number) =>
  `color-mix(in srgb, ${accent} ${share}%, ${bg})`;

export const wordsCss = (
  palette: Palette,
) => `.words { position: absolute; color: ${palette.text}; }
p { margin: 0; }
h1 {
  margin: 0 0 0 -0.05em;
  line-height: 1.1;
  font-weight: ${WORDMARK.weight};
  letter-spacing: 0.08em;
}`;

const pageCss = (palette: Palette) => `.sentinel {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  image-rendering: pixelated;
}
${wordsCss(palette)}
.tag { display: flex; gap: 0.5em; align-items: center; margin-top: 0.58em; }
.splits { display: flex; gap: 0.16em; font-weight: 700; }
.splits span {
  padding: 0.13em 0.42em;
  background: ${tinted(palette, 17)};
  border: 0.04em solid ${tinted(palette, 45)};
  border-radius: 0.21em;
}
.splits span:first-child {
  color: ${onAccent(palette)};
  background: ${palette.accent};
  border-color: ${palette.accent};
}`;

export const NAME = `<h1>${WORDMARK.text}</h1>`;

export const NAME_AND_TAGLINE = `${NAME}
<p class="tag">work with your agents <span class="splits"><span>side</span><span>by</span><span>side</span></span></p>`;

export const sentinelPage = ({ size, dot = 4, eye, css, body, palette = ONE_DARK }: Page) => {
  const picture = sentinelUrl({
    columns: Math.ceil(size.width / dot),
    rows: Math.ceil(size.height / dot),
    eye,
    palette,
  });

  return pageHtml(
    `${canvasCss(size, palette.bg)}
${pageCss(palette)}
${css}`,
    `<img class="sentinel" alt="" src="${picture}">
${body}`,
  );
};

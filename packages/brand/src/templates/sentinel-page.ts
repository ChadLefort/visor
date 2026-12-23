import { ONE_DARK } from '@visor/shared/appearance/themes';

import { sentinelPng } from '../dither/sentinel.node';
import { WORDMARK } from '../wordmark';
import { canvasCss, pageHtml } from './page';

interface Page {
  size: { width: number; height: number };
  dot?: number;
  eye: Parameters<typeof sentinelPng>[0]['eye'];
  css: string;
  body: string;
}

const tinted = (share: number) =>
  `color-mix(in srgb, ${ONE_DARK.accent} ${share}%, ${ONE_DARK.bg})`;

const CSS = `.sentinel {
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
.tag { display: flex; gap: 0.5em; align-items: center; margin-top: 0.58em; }
.splits { display: flex; gap: 0.16em; font-weight: 700; }
.splits span {
  padding: 0.13em 0.42em;
  background: ${tinted(17)};
  border: 0.04em solid ${tinted(45)};
  border-radius: 0.21em;
}
.splits span:first-child {
  color: ${ONE_DARK.bg};
  background: ${ONE_DARK.accent};
  border-color: ${ONE_DARK.accent};
}`;

export const NAME = `<h1>${WORDMARK.text}</h1>`;

export const NAME_AND_TAGLINE = `${NAME}
<p class="tag">work with your agents <span class="splits"><span>side</span><span>by</span><span>side</span></span></p>`;

export const sentinelPage = ({ size, dot = 4, eye, css, body }: Page) => {
  const png = sentinelPng({
    columns: Math.ceil(size.width / dot),
    rows: Math.ceil(size.height / dot),
    eye,
  });

  return pageHtml(
    `${canvasCss(size, ONE_DARK.bg)}
${CSS}
${css}`,
    `<img class="sentinel" alt="" src="data:image/png;base64,${Buffer.from(png).toString('base64')}">
${body}`,
  );
};

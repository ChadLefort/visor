import { ONE_DARK } from '@visor/shared/appearance/themes';
import { DEFAULT_WORKFLOW } from '@visor/shared/workflow/workflow-config';

import { MASCOT_VIEW_BOX } from '../mascot';
import { BRAND_COLORS } from '../palette';
import { mascotPaths } from '../svg';
import { TAGLINE, WORDMARK } from '../wordmark';
import { STAGE_CHECK_SVG, STAGE_SKIP_SVG } from './banner';
import { canvasCss, cursorCss, DOT_GRID_CSS, pageHtml } from './page';

/**
 * Apple App Store Connect Universal Creative Asset at 1x. Rendered at scale 2 for the 5244 by 2950
 * PNG that fills both the Product Page Header and Search Results slots.
 */
export const APP_STORE_HEADER = { width: 2622, height: 1475 };

/**
 * Apple's art safe area at 1x (1402 by 962 at x=1921, y=660 in the 2x PNG). Key artwork stays
 * inside this box so iPhone portrait crops and lower title overlays never clip it.
 */
export const APP_STORE_HEADER_SAFE = { left: 960.5, top: 330, width: 701, height: 481 };

const STYLE = `${canvasCss(APP_STORE_HEADER, ONE_DARK.bg)}
${DOT_GRID_CSS}
.safe {
  position: absolute;
  left: ${APP_STORE_HEADER_SAFE.left}px;
  top: ${APP_STORE_HEADER_SAFE.top}px;
  width: ${APP_STORE_HEADER_SAFE.width}px;
  height: ${APP_STORE_HEADER_SAFE.height}px;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  text-align: center;
}
.mascot {
  width: 176px;
  height: 176px;
  filter: drop-shadow(0 0 22px color-mix(in srgb, ${BRAND_COLORS.accent} 20%, transparent))
    drop-shadow(0 0 6px color-mix(in srgb, ${BRAND_COLORS.accent} 14%, transparent));
}
.name {
  margin: 26px 0 0;
  font-size: 86px;
  line-height: 1;
  font-weight: ${WORDMARK.weight};
  letter-spacing: ${WORDMARK.tracking};
  text-indent: ${WORDMARK.tracking};
  color: ${BRAND_COLORS.text};
}
.tag {
  margin: 20px 0 0;
  font-size: 25px;
  line-height: 1.2;
  font-weight: 200;
  color: ${BRAND_COLORS.muted};
  white-space: nowrap;
}
${cursorCss(BRAND_COLORS.accent)}
.stages {
  display: flex;
  gap: 16px;
  margin: 30px 0 0;
  padding: 0;
  list-style: none;
}
.stages svg {
  display: block;
  width: 34px;
  height: 34px;
}`;

export const appStoreHeaderHtml = () =>
  pageHtml(
    STYLE,
    `<div class="safe">
<svg class="mascot" viewBox="${MASCOT_VIEW_BOX}" shape-rendering="crispEdges">${mascotPaths()}</svg>
<h1 class="name">${WORDMARK.text}</h1>
<p class="tag">${TAGLINE}<span class="cursor"></span></p>
<ul class="stages">${DEFAULT_WORKFLOW.stages.map(({ skippable }) => `<li>${skippable ? STAGE_SKIP_SVG : STAGE_CHECK_SVG}</li>`).join('')}</ul>
</div>`,
  );

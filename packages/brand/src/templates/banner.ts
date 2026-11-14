import { DEFAULT_WORKFLOW, type WorkflowStage } from '@visor/shared/workflow-config';

import { BRAND_COLORS } from '../palette';
import { SENTINEL_VIEW_BOX } from '../sentinel';
import { sentinelPaths } from '../svg';
import { TAGLINE, WORDMARK } from '../wordmark';
import { FONT_FACE } from './fonts';

export const BANNER = { width: 1600, height: 480 };

const CHECK = `<svg viewBox="0 0 48 48" aria-hidden="true"><circle cx="24" cy="24" r="24" fill="${BRAND_COLORS.accent}"/><path d="M19.5 24.5l3 3.75L29 19" fill="none" stroke="${BRAND_COLORS.ink}" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/></svg>`;

const SKIP = `<svg viewBox="0 0 48 48" aria-hidden="true"><circle cx="24" cy="24" r="23" fill="none" stroke="${BRAND_COLORS.border}" stroke-width="2" stroke-dasharray="5.4 4.5"/><rect x="18.5" y="22.75" width="11" height="2.5" fill="${BRAND_COLORS.skipped}"/></svg>`;

// The banner's item skips the stage work can leave out, as a ticket whose bug needs no reproducing
// does.
const stage = ({ name, skippable }: WorkflowStage) =>
  `<li${skippable ? ' class="skipped"' : ''}>${skippable ? SKIP : CHECK}${name}</li>`;

/**
 * The README banner, 1600 by 480: Sentinel glowing on the left, the wordmark, the tagline with its
 * block cursor, and an item's stages done but one.
 */
export const bannerHtml = () => `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<style>
${FONT_FACE}
html, body { margin: 0; }
body {
  position: relative;
  width: ${BANNER.width}px;
  height: ${BANNER.height}px;
  overflow: hidden;
  background: ${BRAND_COLORS.ink};
  font-family: '${WORDMARK.font}';
}
.sentinel {
  position: absolute;
  top: 100px;
  left: 110px;
  width: 280px;
  height: 280px;
  filter: drop-shadow(0 0 24px color-mix(in srgb, ${BRAND_COLORS.accent} 18%, transparent))
    drop-shadow(0 0 6px color-mix(in srgb, ${BRAND_COLORS.accent} 12%, transparent));
}
.words { position: absolute; top: 83.5px; left: 462px; }
.name {
  margin: 0;
  font-size: 120px;
  line-height: 1;
  font-weight: ${WORDMARK.weight};
  letter-spacing: ${WORDMARK.tracking};
  color: ${BRAND_COLORS.text};
}
.tag {
  margin: 27.5px 0 0;
  font-size: 36px;
  line-height: 1.2;
  font-weight: ${WORDMARK.weight};
  color: ${BRAND_COLORS.muted};
}
.cursor {
  display: inline-block;
  width: 0.55em;
  height: 0.95em;
  margin-left: 0.08em;
  vertical-align: -0.1em;
  background: ${BRAND_COLORS.accent};
}
.stages {
  display: flex;
  gap: 18px;
  margin: 41px 0 0;
  padding: 0;
  list-style: none;
}
.stages li {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 17px;
  font-size: 14px;
  line-height: 1;
  font-weight: 500;
  color: ${BRAND_COLORS.muted};
}
.stages svg { width: 48px; height: 48px; }
.stages .skipped { color: ${BRAND_COLORS.skipped}; }
</style>
</head>
<body>
<svg class="sentinel" viewBox="${SENTINEL_VIEW_BOX}" shape-rendering="crispEdges">${sentinelPaths()}</svg>
<div class="words">
<h1 class="name">${WORDMARK.text}</h1>
<p class="tag">${TAGLINE}<span class="cursor"></span></p>
<ul class="stages">${DEFAULT_WORKFLOW.stages.map(stage).join('')}</ul>
</div>
</body>
</html>
`;

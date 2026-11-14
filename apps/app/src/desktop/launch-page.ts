import { INTRO_MS, SCAN, SCAN_MS } from '@visor/brand/intro';
import { LAUNCH_BACKGROUND } from '@visor/brand/palette';
import {
  SENTINEL_PARTS,
  SENTINEL_VIEW_BOX,
  STARTUP_MARK_SIZE,
  toneColor,
} from '@visor/brand/sentinel';
import { ONE_DARK } from '@visor/shared/appearance/themes';

import { introEyeKeyframes } from '@/web/pwa/launch-intro';

// The app draws the eye in the theme's accent, which only its page knows; the launch page uses the
// default theme's, as the launch image does.
const ACCENT = ONE_DARK.accent;

const paths = (layers: readonly { tone: Parameters<typeof toneColor>[0]; d: string }[]) =>
  layers.map(({ tone, d }) => `<path fill="${toneColor(tone, ACCENT)}" d="${d}"/>`).join('');

// Sentinel as the app's `SentinelMark` draws it, with the pupil in its own group to move.
const mark = `<svg class="mark" viewBox="${SENTINEL_VIEW_BOX}" width="${STARTUP_MARK_SIZE}" height="${STARTUP_MARK_SIZE}" shape-rendering="crispEdges" aria-hidden="true"><defs><clipPath id="lens"><path d="${SENTINEL_PARTS.lens}"/></clipPath></defs>${paths(SENTINEL_PARTS.body)}<path fill="${toneColor('void', ACCENT)}" d="${SENTINEL_PARTS.lens}"/><g clip-path="url(#lens)"><g class="pupil">${paths(SENTINEL_PARTS.pupil)}</g></g>${paths(SENTINEL_PARTS.glint)}</svg>`;

// The loader's scan, as `loading.css` plays it: a step every tenth of a second.
const scanKeyframes = `@keyframes launch-scan{${SCAN.map(
  (across, step) => `${((step / SCAN.length) * 100).toFixed(3)}%{translate:${across}px}`,
).join('')}}`;

// The intro's look, then the loader's scan for as long as the backend takes, as the app's page
// would show them. With reduced motion Sentinel just shows, its eye lit.
const style = `html,body{margin:0;height:100%;background:${LAUNCH_BACKGROUND}}
body{display:grid;place-items:center;overflow:hidden}
.mark{filter:drop-shadow(0 0 ${STARTUP_MARK_SIZE * 0.086}px color-mix(in srgb, ${ACCENT} 18%, transparent)) drop-shadow(0 0 ${STARTUP_MARK_SIZE * 0.023}px color-mix(in srgb, ${ACCENT} 12%, transparent))}
@media (prefers-reduced-motion: no-preference){
.pupil{animation:launch-eye ${INTRO_MS}ms step-end both,launch-scan ${SCAN_MS}ms step-end ${INTRO_MS}ms infinite}}
${introEyeKeyframes('launch-eye')}
${scanKeyframes}`;

/**
 * The page the desktop window shows from the moment it opens, while the backend starts: Sentinel's
 * launch intro, then the app's loader. It runs no script and loads nothing, and the app's page
 * carries the intro on from where this left it.
 */
export const LAUNCH_PAGE = `<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'"><title>Visor</title><style>${style}</style></head><body>${mark}</body></html>`;

import { INTRO_MS, SCAN, SCAN_MS } from '@visor/brand/intro';
import {
  SENTINEL_PARTS,
  SENTINEL_VIEW_BOX,
  STARTUP_MARK_SIZE,
  toneColor,
} from '@visor/brand/sentinel';
import type { LaunchColors } from '@visor/shared/appearance/launch-colors';

import { introEyeKeyframes } from '@/web/pwa/launch-intro';

const paths = (
  layers: readonly { tone: Parameters<typeof toneColor>[0]; d: string }[],
  accent: string,
) => layers.map(({ tone, d }) => `<path fill="${toneColor(tone, accent)}" d="${d}"/>`).join('');

// Sentinel as the app's `SentinelMark` draws it, with the pupil in its own group to move.
const mark = (accent: string) =>
  `<svg class="mark" viewBox="${SENTINEL_VIEW_BOX}" width="${STARTUP_MARK_SIZE}" height="${STARTUP_MARK_SIZE}" shape-rendering="crispEdges" aria-hidden="true"><defs><clipPath id="lens"><path d="${SENTINEL_PARTS.lens}"/></clipPath></defs>${paths(SENTINEL_PARTS.body, accent)}<path fill="${toneColor('void', accent)}" d="${SENTINEL_PARTS.lens}"/><g clip-path="url(#lens)"><g class="pupil">${paths(SENTINEL_PARTS.pupil, accent)}</g></g>${paths(SENTINEL_PARTS.glint, accent)}</svg>`;

// The loader's scan, as `loading.css` plays it: a step every tenth of a second.
const scanKeyframes = `@keyframes launch-scan{${SCAN.map(
  (across, step) => `${((step / SCAN.length) * 100).toFixed(3)}%{translate:${across}px}`,
).join('')}}`;

// The intro's look, then the loader's scan for as long as the backend takes, as the app's page
// would show them. With reduced motion Sentinel just shows, its eye lit.
const style = ({ background, accent }: LaunchColors) =>
  `html,body{margin:0;height:100%;background:${background}}
body{display:grid;place-items:center;overflow:hidden}
.mark{filter:drop-shadow(0 0 ${STARTUP_MARK_SIZE * 0.086}px color-mix(in srgb, ${accent} 18%, transparent)) drop-shadow(0 0 ${STARTUP_MARK_SIZE * 0.023}px color-mix(in srgb, ${accent} 12%, transparent))}
@media (prefers-reduced-motion: no-preference){
.pupil{animation:launch-eye ${INTRO_MS}ms step-end both,launch-scan ${SCAN_MS}ms step-end ${INTRO_MS}ms infinite}}
${introEyeKeyframes('launch-eye')}
${scanKeyframes}`;

/**
 * The page the desktop window shows from the moment it opens, while the backend starts: Sentinel's
 * launch intro, then the app's loader, in the colors this Mac's page last drew its theme in. It runs
 * no script and loads nothing, and the app's page carries the intro on from where this left it.
 */
export const launchPage = (colors: LaunchColors) =>
  `<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'"><title>Visor</title><style>${style(colors)}</style></head><body>${mark(colors.accent)}</body></html>`;
